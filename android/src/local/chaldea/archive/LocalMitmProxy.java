package local.chaldea.archive;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Pure-Java read-only local HTTP/HTTPS MITM proxy bound strictly to 127.0.0.1.
 * - Non-FGO hosts are blindly TCP-spliced without TLS termination (zero interference).
 * - FGO/Bilibili/channel hosts use dynamic per-host SAN certs signed by local CertAuthority.
 * - Never modifies request or response bytes; tees toplogin responses off-path and saves sanitized JSON.
 */
public final class LocalMitmProxy {
    public interface Listener {
        void onLog(String message);
        void onCaptured(File savedFile, FgoPayloadDecoder.DecodedCapture capture);
    }

    private static final int MAX_CAPTURE_BYTES = 32 * 1024 * 1024;
    private static final int MAX_REQ_BODY_INSPECT = 64 * 1024;
    private static final int SOCKET_TIMEOUT_MS = 30_000;

    private final CertAuthority ca;
    private final File captureDir;
    private final Listener listener;
    private final SSLSocketFactory upstreamSslFactory;
    private volatile boolean captureAllHosts;
    private volatile boolean passthroughOnly = false;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private int boundPort = -1;

    public LocalMitmProxy(CertAuthority ca, File captureDir, boolean captureAllHosts, Listener listener) {
        this(ca, captureDir, captureAllHosts, (SSLSocketFactory) SSLSocketFactory.getDefault(), listener);
    }

    public LocalMitmProxy(
            CertAuthority ca,
            File captureDir,
            boolean captureAllHosts,
            SSLSocketFactory upstreamSslFactory,
            Listener listener) {
        this.ca = ca;
        this.captureDir = captureDir;
        this.captureAllHosts = captureAllHosts;
        this.upstreamSslFactory = upstreamSslFactory;
        this.listener = listener;
    }

    public void setCaptureAllHosts(boolean all) {
        this.captureAllHosts = all;
    }

    public void setPassthroughOnly(boolean passthroughOnly) {
        this.passthroughOnly = passthroughOnly;
    }

    public int start(int preferredPort) throws IOException {
        if (!running.compareAndSet(false, true)) {
            return boundPort;
        }
        if (!captureDir.exists() && !captureDir.mkdirs()) {
            running.set(false);
            throw new IOException("Cannot create capture directory: " + captureDir);
        }
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        try {
            serverSocket = new ServerSocket(preferredPort, 64, loopback);
        } catch (IOException busy) {
            serverSocket = new ServerSocket(0, 64, loopback);
        }
        boundPort = serverSocket.getLocalPort();
        pool = Executors.newCachedThreadPool();
        pool.execute(this::acceptLoop);
        log("本地只读代理已启动: 127.0.0.1:" + boundPort);
        return boundPort;
    }

    public int getBoundPort() {
        return boundPort;
    }

    public boolean isRunning() {
        return running.get();
    }

    public void stop() {
        if (!running.compareAndSet(true, false)) return;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        if (pool != null) pool.shutdownNow();
        log("本地代理已停止");
    }

    private void acceptLoop() {
        while (running.get()) {
            try {
                Socket client = serverSocket.accept();
                pool.execute(() -> handleClient(client));
            } catch (IOException e) {
                if (running.get()) {
                    log("Accept 错误: " + e.getMessage());
                }
                break;
            }
        }
    }

    private void handleClient(Socket client) {
        try {
            client.setSoTimeout(SOCKET_TIMEOUT_MS);
            // Read initial proxy request line/headers directly from raw stream (no read-ahead)
            // so SSLSocket handshakes after CONNECT never lose early bytes.
            InputStream rawIn = client.getInputStream();
            OutputStream out = client.getOutputStream();

            String requestLine = readLineCrlf(rawIn);
            if (requestLine == null || requestLine.isEmpty()) {
                client.close();
                return;
            }
            String[] parts = requestLine.split(" ");
            if (parts.length < 3) {
                client.close();
                return;
            }
            String method = parts[0];
            String target = parts[1];
            String version = parts[2];

            if ("CONNECT".equalsIgnoreCase(method)) {
                // Drain CONNECT headers directly from rawIn
                readHeaders(rawIn);
                String host = target;
                int port = 443;
                int colon = target.lastIndexOf(':');
                if (colon > 0 && !target.endsWith("]")) {
                    host = target.substring(0, colon);
                    try {
                        port = Integer.parseInt(target.substring(colon + 1));
                    } catch (NumberFormatException ignored) {
                        port = 443;
                    }
                }
                if (host.startsWith("[") && host.endsWith("]")) {
                    host = host.substring(1, host.length() - 1);
                }

                out.write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();

                if (!passthroughOnly && FgoPayloadDecoder.shouldMitmHost(host, captureAllHosts)) {
                    handleHttpsMitm(client, host, port);
                } else {
                    handleTcpPassthrough(client, rawIn, out, host, port);
                }
            } else {
                BufferedInputStream in = new BufferedInputStream(rawIn, 16384);
                handlePlainHttp(client, in, out, method, target, version);
            }
        } catch (Exception ignored) {
            closeQuietly(client);
        }
    }

    private void handleTcpPassthrough(Socket client, InputStream clientIn, OutputStream clientOut, String host, int port) {
        Socket upstream = new Socket();
        try {
            upstream.connect(new InetSocketAddress(host, port), 15_000);
            upstream.setSoTimeout(SOCKET_TIMEOUT_MS);
            InputStream upIn = upstream.getInputStream();
            OutputStream upOut = upstream.getOutputStream();

            Thread t = new Thread(() -> {
                try {
                    pipe(clientIn, upOut);
                    upstream.shutdownOutput();
                } catch (IOException ignored) {
                }
            });
            t.start();
            try {
                pipe(upIn, clientOut);
                client.shutdownOutput();
            } catch (IOException ignored) {
            }
            t.join(5000);
        } catch (Exception ignored) {
        } finally {
            closeQuietly(upstream);
            closeQuietly(client);
        }
    }

    private void handleHttpsMitm(Socket rawClient, String host, int port) {
        SSLSocket tlsClient = null;
        SSLSocket tlsUpstream = null;
        try {
            SSLContext hostCtx = ca.sslContextForHost(host);
            tlsClient = (SSLSocket) hostCtx.getSocketFactory().createSocket(rawClient, host, port, true);
            tlsClient.setUseClientMode(false);
            tlsClient.setSoTimeout(SOCKET_TIMEOUT_MS);
            try {
                SSLParameters cp = tlsClient.getSSLParameters();
                cp.setApplicationProtocols(new String[]{"http/1.1"});
                tlsClient.setSSLParameters(cp);
            } catch (Throwable ignored) {
            }
            tlsClient.startHandshake();

            Socket rawUp = new Socket();
            rawUp.connect(new InetSocketAddress(host, port), 15_000);
            rawUp.setSoTimeout(SOCKET_TIMEOUT_MS);
            tlsUpstream = (SSLSocket) upstreamSslFactory.createSocket(rawUp, host, port, true);
            tlsUpstream.setUseClientMode(true);
            try {
                SSLParameters up = tlsUpstream.getSSLParameters();
                up.setEndpointIdentificationAlgorithm("HTTPS");
                up.setApplicationProtocols(new String[]{"http/1.1"});
                if (!isLiteralIp(host)) {
                    up.setServerNames(Collections.singletonList(new SNIHostName(host)));
                }
                tlsUpstream.setSSLParameters(up);
            } catch (Throwable ignored) {
            }
            tlsUpstream.startHandshake();

            relayHttpLoop(
                    new BufferedInputStream(tlsClient.getInputStream(), 16384),
                    tlsClient.getOutputStream(),
                    new BufferedInputStream(tlsUpstream.getInputStream(), 16384),
                    tlsUpstream.getOutputStream(),
                    host
            );
        } catch (Exception e) {
            // Avoid noisy logs for expected TLS probe disconnects, only log FGO host handshake errors
            if (host.toLowerCase(Locale.US).contains("fate") || host.toLowerCase(Locale.US).contains("bili")) {
                log("HTTPS 隧道中断 (" + host + "): " + e.getClass().getSimpleName());
            }
        } finally {
            closeQuietly(tlsUpstream);
            closeQuietly(tlsClient);
            closeQuietly(rawClient);
        }
    }

    private void handlePlainHttp(
            Socket client,
            BufferedInputStream clientIn,
            OutputStream clientOut,
            String method,
            String target,
            String version) {
        Socket upstream = null;
        try {
            HeaderBlock reqHeaders = readHeaders(clientIn);
            String host;
            int port = 80;
            String path = target;
            if (target.startsWith("http://")) {
                URL url = new URL(target);
                host = url.getHost();
                port = url.getPort() > 0 ? url.getPort() : 80;
                path = url.getFile().isEmpty() ? "/" : url.getFile();
            } else {
                String hostHeader = reqHeaders.getIgnoreCase("Host");
                if (hostHeader == null) return;
                int colon = hostHeader.lastIndexOf(':');
                if (colon > 0) {
                    host = hostHeader.substring(0, colon);
                    port = Integer.parseInt(hostHeader.substring(colon + 1));
                } else {
                    host = hostHeader;
                }
            }

            upstream = new Socket();
            upstream.connect(new InetSocketAddress(host, port), 15_000);
            upstream.setSoTimeout(SOCKET_TIMEOUT_MS);
            BufferedInputStream upIn = new BufferedInputStream(upstream.getInputStream(), 16384);
            OutputStream upOut = upstream.getOutputStream();

            String reqLine = method + " " + path + " " + version;
            relaySingleExchange(reqLine, method, path, reqHeaders, clientIn, clientOut, upIn, upOut, host);
        } catch (Exception ignored) {
        } finally {
            closeQuietly(upstream);
            closeQuietly(client);
        }
    }

    private void relayHttpLoop(
            BufferedInputStream clientIn,
            OutputStream clientOut,
            BufferedInputStream upIn,
            OutputStream upOut,
            String host) throws IOException {
        while (running.get()) {
            String reqLine = readLineCrlf(clientIn);
            if (reqLine == null || reqLine.isEmpty()) break;
            String[] parts = reqLine.split(" ");
            if (parts.length < 3) break;
            String method = parts[0];
            String path = parts[1];
            HeaderBlock reqHeaders = readHeaders(clientIn);

            boolean keepAlive = relaySingleExchange(reqLine, method, path, reqHeaders, clientIn, clientOut, upIn, upOut, host);
            if (!keepAlive) break;
        }
    }

    private boolean relaySingleExchange(
            String reqLine,
            String method,
            String path,
            HeaderBlock reqHeaders,
            BufferedInputStream clientIn,
            OutputStream clientOut,
            BufferedInputStream upIn,
            OutputStream upOut,
            String host) throws IOException {
        // 1. Forward request line + exact headers to upstream
        upOut.write((reqLine + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
        upOut.write(reqHeaders.rawBytes);
        ByteArrayOutputStream reqBodyTee = new ByteArrayOutputStream();
        forwardBody(clientIn, upOut, reqHeaders, reqBodyTee, MAX_REQ_BODY_INSPECT, false);
        upOut.flush();

        String reqBodyPreview = (!passthroughOnly && reqBodyTee.size() > 0)
                ? new String(reqBodyTee.toByteArray(), StandardCharsets.UTF_8)
                : "";
        boolean candidate = !passthroughOnly && FgoPayloadDecoder.isToploginRequest(host, path, reqBodyPreview);

        // 2. Read upstream response status line (handle 100 Continue if present)
        String statusLine;
        HeaderBlock respHeaders;
        while (true) {
            statusLine = readLineCrlf(upIn);
            if (statusLine == null) return false;
            respHeaders = readHeaders(upIn);
            clientOut.write((statusLine + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
            clientOut.write(respHeaders.rawBytes);
            int code = parseStatusCode(statusLine);
            if (code >= 100 && code < 200 && code != 101) {
                clientOut.flush();
                continue;
            }
            break;
        }

        int statusCode = parseStatusCode(statusLine);
        boolean noBody = "HEAD".equalsIgnoreCase(method)
                || (statusCode >= 100 && statusCode < 200)
                || statusCode == 204
                || statusCode == 304;

        ByteArrayOutputStream respTee = candidate ? new ByteArrayOutputStream() : null;
        boolean eofFramed = false;
        if (!noBody) {
            eofFramed = forwardBody(upIn, clientOut, respHeaders, respTee, MAX_CAPTURE_BYTES, true);
        }
        clientOut.flush();

        if (candidate && respTee != null && respTee.size() > 0) {
            byte[] captured = respTee.toByteArray();
            String encoding = respHeaders.getIgnoreCase("Content-Encoding");
            String finalPath = path;
            int finalCode = statusCode;
            pool.execute(() -> processCandidate(host, finalPath, finalCode, captured, encoding));
        }

        if (eofFramed) return false;
        String reqConn = reqHeaders.getIgnoreCase("Connection");
        String respConn = respHeaders.getIgnoreCase("Connection");
        if (reqConn != null && reqConn.toLowerCase(Locale.US).contains("close")) return false;
        if (respConn != null && respConn.toLowerCase(Locale.US).contains("close")) return false;
        return true;
    }

    private void processCandidate(
            String host,
            String path,
            int statusCode,
            byte[] bodyBytes,
            String contentEncoding) {
        FgoPayloadDecoder.DecodedCapture decoded =
                FgoPayloadDecoder.decodeAndSanitize(host, path, statusCode, bodyBytes, contentEncoding);
        if (decoded == null) {
            log("命中 toplogin 请求但非有效御主数据 (" + host + " HTTP " + statusCode + ", " + bodyBytes.length + "B)");
            return;
        }
        try {
            String ts = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(new Date());
            String safeHost = host.replaceAll("[^a-zA-Z0-9.-]", "_");
            if (safeHost.length() > 80) safeHost = safeHost.substring(0, 80);
            File out = new File(captureDir, "toplogin_" + ts + "_" + safeHost + ".json");
            File tmp = new File(captureDir, out.getName() + ".tmp");
            byte[] jsonBytes = decoded.envelope.toString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(jsonBytes);
            }
            if (!tmp.renameTo(out)) {
                throw new IOException("Rename failed: " + out);
            }
            log("[捕获成功] " + decoded.masterName + " (" + decoded.stepsSummary + ", " + bodyBytes.length + "B)");
            if (listener != null) {
                listener.onCaptured(out, decoded);
            }
        } catch (Exception e) {
            log("落盘失败: " + e.getMessage());
        }
    }

    /**
     * Forwards HTTP message body untouched on the wire while optionally teeing the decoded entity bytes.
     * Returns true if body was EOF-delimited (connection must close).
     */
    private static boolean forwardBody(
            InputStream in,
            OutputStream out,
            HeaderBlock headers,
            ByteArrayOutputStream tee,
            int maxTeeBytes,
            boolean allowEofFraming) throws IOException {
        String te = headers.getIgnoreCase("Transfer-Encoding");
        if (te != null && te.toLowerCase(Locale.US).contains("chunked")) {
            forwardChunked(in, out, tee, maxTeeBytes);
            return false;
        }
        String cl = headers.getIgnoreCase("Content-Length");
        if (cl != null) {
            long len;
            try {
                len = Long.parseLong(cl.trim());
            } catch (NumberFormatException e) {
                len = 0;
            }
            if (len > 0) {
                copyExact(in, out, len, tee, maxTeeBytes);
            }
            return false;
        }
        if (allowEofFraming) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                if (tee != null && tee.size() < maxTeeBytes) {
                    int keep = Math.min(n, maxTeeBytes - tee.size());
                    tee.write(buf, 0, keep);
                }
            }
            return true;
        }
        return false;
    }

    private static void forwardChunked(
            InputStream in,
            OutputStream out,
            ByteArrayOutputStream tee,
            int maxTeeBytes) throws IOException {
        while (true) {
            String sizeLine = readLineCrlf(in);
            if (sizeLine == null) throw new EOFException("Unexpected EOF in chunked stream");
            out.write((sizeLine + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
            String hex = sizeLine.split(";", 2)[0].trim();
            int chunkSize = Integer.parseInt(hex, 16);
            if (chunkSize == 0) {
                // Forward trailing headers until empty line
                while (true) {
                    String trailer = readLineCrlf(in);
                    if (trailer == null) break;
                    out.write((trailer + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
                    if (trailer.isEmpty()) break;
                }
                break;
            }
            copyExact(in, out, chunkSize, tee, maxTeeBytes);
            String crlf = readLineCrlf(in);
            if (crlf == null) throw new EOFException("Missing CRLF after chunk");
            out.write((crlf + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
        }
    }

    private static void copyExact(
            InputStream in,
            OutputStream out,
            long length,
            ByteArrayOutputStream tee,
            int maxTeeBytes) throws IOException {
        byte[] buf = new byte[16384];
        long remaining = length;
        while (remaining > 0) {
            int want = (int) Math.min(buf.length, remaining);
            int n = in.read(buf, 0, want);
            if (n == -1) throw new EOFException("Premature EOF");
            out.write(buf, 0, n);
            if (tee != null && tee.size() < maxTeeBytes) {
                int keep = Math.min(n, maxTeeBytes - tee.size());
                tee.write(buf, 0, keep);
            }
            remaining -= n;
        }
    }

    private static final class HeaderBlock {
        final Map<String, String> headers;
        final byte[] rawBytes;

        HeaderBlock(Map<String, String> headers, byte[] rawBytes) {
            this.headers = headers;
            this.rawBytes = rawBytes;
        }

        String getIgnoreCase(String name) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
            }
            return null;
        }
    }

    private static HeaderBlock readHeaders(InputStream in) throws IOException {
        Map<String, String> map = new LinkedHashMap<>();
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        while (true) {
            String line = readLineCrlf(in);
            if (line == null) throw new EOFException("EOF reading headers");
            raw.write((line + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
            if (line.isEmpty()) break;
            int colon = line.indexOf(':');
            if (colon > 0) {
                String k = line.substring(0, colon).trim();
                String v = line.substring(colon + 1).trim();
                map.put(k, v);
            }
        }
        return new HeaderBlock(map, raw.toByteArray());
    }

    private static String readLineCrlf(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(128);
        int b;
        boolean any = false;
        while ((b = in.read()) != -1) {
            any = true;
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
            if (buf.size() > 65536) throw new IOException("Header line too long");
        }
        if (!any) return null;
        return new String(buf.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static int parseStatusCode(String statusLine) {
        if (statusLine == null) return 0;
        String[] parts = statusLine.split(" ");
        if (parts.length < 2) return 0;
        try {
            return Integer.parseInt(parts[1].trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static boolean isLiteralIp(String host) {
        return host.matches("^[0-9.]+$") || host.contains(":");
    }

    private static void pipe(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
            out.flush();
        }
    }

    private void log(String msg) {
        if (listener != null) listener.onLog(msg);
    }

    private static void closeQuietly(Socket s) {
        if (s != null) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }
    }
}
