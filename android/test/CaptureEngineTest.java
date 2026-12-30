package local.chaldea.archive;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.Base64;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.GZIPOutputStream;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManagerFactory;
import org.json.JSONObject;

/**
 * End-to-end JVM verification of:
 * 1. CertAuthority CA + leaf X.509 v3 generation (verified via real openssl CLI).
 * 2. FgoPayloadDecoder decoding (raw JSON, gzip, URL-encoded Base64+gzip) & privacy stripping.
 * 3. Live HTTPS CONNECT MITM (Content-Length & chunked) + selective non-FGO TCP passthrough.
 */
public final class CaptureEngineTest {
    private static final String SAMPLE_TOPLOGIN =
            "{\"response\":[{\"resCode\":\"00\",\"success\":{\"authKey\":\"SECRET_AUTH_123\"}}],"
            + "\"cache\":{\"replaced\":{"
            + "\"userGame\":[{\"name\":\"测试御主\",\"friendCode\":\"123456789\",\"userId\":999888,\"authKey\":\"DROP_ME\",\"secretKey\":\"DROP_SECRET\",\"sign\":\"DROP_SIGN\",\"token\":\"DROP_TOKEN\",\"stone\":420}],"
            + "\"userSvt\":[{\"svtId\":100100,\"lv\":120,\"userId\":999888}],"
            + "\"userItem\":[{\"itemId\":6501,\"num\":99}],"
            + "\"secretUnknownTable\":[{\"cookie\":\"DROP_TABLE\"}]"
            + "},\"updated\":{\"userLogin\":[{\"seqLoginCount\":100,\"session\":\"DROP_SESSION\"}]}}}";

    public static void main(String[] args) throws Exception {
        File tmpDir = Files.createTempDirectory("chaldea-capture-test-").toFile();
        try {
            testCertAuthorityWithOpenSsl(tmpDir);
            testDecoderFormatsAndSanitization();
            testLiveHttpsMitmAndPassthrough(tmpDir);
            System.out.println("ALL CAPTURE ENGINE E2E TESTS PASSED!");
        } finally {
            deleteRecursive(tmpDir);
        }
    }

    private static void testCertAuthorityWithOpenSsl(File tmpDir) throws Exception {
        File caDir = new File(tmpDir, "ca");
        CertAuthority ca = CertAuthority.loadOrCreate(caDir);
        File caPem = new File(caDir, "ca_cert.pem");
        assertTrue(caPem.isFile(), "CA PEM file created");

        X509Certificate leaf = ca.issueLeafCert("line3-s2-bili-fate.bilibiligame.net");
        File leafPem = new File(tmpDir, "leaf.pem");
        try (FileOutputStream fos = new FileOutputStream(leafPem)) {
            fos.write(CertAuthority.toPem(leaf.getEncoded()).getBytes(StandardCharsets.US_ASCII));
        }

        // Verify subject_hash_old matches real OpenSSL output
        String opensslHash = runCmd("openssl", "x509", "-in", caPem.getAbsolutePath(), "-subject_hash_old", "-noout").trim();
        assertEquals(opensslHash + ".0", ca.getAndroidCertFilename(), "subject_hash_old matches OpenSSL");

        // Verify leaf cert against CA using real OpenSSL
        String verifyOut = runCmd("openssl", "verify", "-CAfile", caPem.getAbsolutePath(), leafPem.getAbsolutePath());
        assertTrue(verifyOut.contains(": OK"), "OpenSSL verify leaf against CA: " + verifyOut);

        // Verify SAN & EKU & BasicConstraints in OpenSSL text dump
        String leafText = runCmd("openssl", "x509", "-in", leafPem.getAbsolutePath(), "-text", "-noout");
        assertTrue(leafText.contains("DNS:line3-s2-bili-fate.bilibiligame.net"), "Leaf SAN present");
        assertTrue(leafText.contains("TLS Web Server Authentication"), "Leaf EKU serverAuth present");
        assertTrue(leafText.contains("CA:FALSE"), "Leaf CA:FALSE present");

        String caText = runCmd("openssl", "x509", "-in", caPem.getAbsolutePath(), "-text", "-noout");
        assertTrue(caText.contains("CA:TRUE"), "CA:TRUE present");
        assertTrue(caText.contains("Certificate Sign"), "CA keyCertSign present");

        // Reload persistence check
        CertAuthority reloaded = CertAuthority.loadOrCreate(caDir);
        assertEquals(ca.getCertPemSha256(), reloaded.getCertPemSha256(), "CA reload preserves fingerprint");
        System.out.println("[PASS] CertAuthority OpenSSL verification (" + ca.getAndroidCertFilename() + ")");
    }

    private static void testDecoderFormatsAndSanitization() throws Exception {
        // 1. Raw JSON
        FgoPayloadDecoder.DecodedCapture c1 = FgoPayloadDecoder.decodeAndSanitize(
                "line3-s2-bili-fate.bilibiligame.net", "/rongame_master/ac.php?_key=toplogin",
                200, SAMPLE_TOPLOGIN.getBytes(StandardCharsets.UTF_8), "");
        verifySanitized(c1, "raw json");

        // 2. GZIP JSON
        byte[] gz = gzip(SAMPLE_TOPLOGIN.getBytes(StandardCharsets.UTF_8));
        FgoPayloadDecoder.DecodedCapture c2 = FgoPayloadDecoder.decodeAndSanitize(
                "line3-s2-bili-fate.bilibiligame.net", "/rongame_master/ac.php?_key=toplogin",
                200, gz, "gzip");
        verifySanitized(c2, "gzip json");

        // 3. URL-encoded Base64(GZIP(JSON))
        String b64 = Base64.getEncoder().encodeToString(gz);
        String urlEnc = URLEncoder.encode(b64, "UTF-8");
        FgoPayloadDecoder.DecodedCapture c3 = FgoPayloadDecoder.decodeAndSanitize(
                "line3-s2-bili-fate.bilibiligame.net", "/rongame_master/ac.php?_key=toplogin",
                200, urlEnc.getBytes(StandardCharsets.UTF_8), "");
        verifySanitized(c3, "url->base64->gzip");

        // 4. Host routing checks
        assertTrue(FgoPayloadDecoder.shouldMitmHost("line3-s2-bili-fate.bilibiligame.net", false), "MITM FGO CN");
        assertTrue(FgoPayloadDecoder.shouldMitmHost("le1-bili-fate.bilibiligame.net", false), "MITM FGO CN le1");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("line1-patch-fate.bilibiligame.net", false), "Passthrough patch CDN 1");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("line4-patch-fate.bilibiligame.net", false), "Passthrough patch CDN 4");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("line1-log.biligame.net", false), "Passthrough telemetry log");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("dataflow.biliapi.com", false), "Passthrough dataflow");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("p.biligame.com", false), "Passthrough static CDN");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("static.atlasacademy.io", false), "Passthrough Atlas");
        assertTrue(!FgoPayloadDecoder.shouldMitmHost("weixin.qq.com", false), "Passthrough WeChat");
        assertTrue(!FgoPayloadDecoder.isToploginRequest("log2billions.bilibiligame.net", "/toplogin", ""), "Ignore telemetry");
        System.out.println("[PASS] FgoPayloadDecoder formats + whitelist + privacy stripping");
    }

    private static void verifySanitized(FgoPayloadDecoder.DecodedCapture c, String label) throws Exception {
        assertTrue(c != null, label + " decoded");
        assertEquals("测试御主", c.masterName, label + " masterName");
        assertEquals("123456789", c.friendCode, label + " friendCode");
        String out = c.envelope.toString();
        assertTrue(!out.contains("DROP_ME"), label + " stripped authKey");
        assertTrue(!out.contains("DROP_SECRET"), label + " stripped secretKey");
        assertTrue(!out.contains("DROP_SIGN"), label + " stripped sign");
        assertTrue(!out.contains("DROP_TOKEN"), label + " stripped token");
        assertTrue(!out.contains("DROP_SESSION"), label + " stripped session");
        assertTrue(!out.contains("secretUnknownTable"), label + " dropped non-whitelisted table");
        assertTrue(!out.contains("999888"), label + " stripped userId");
        assertTrue(out.contains("123456789"), label + " preserved friendCode");
        assertTrue(out.contains("100100"), label + " preserved userSvt");
    }

    private static void testLiveHttpsMitmAndPassthrough(File tmpDir) throws Exception {
        // Create two independent CAs: one for our MITM proxy, one for the mock upstream FGO server.
        CertAuthority mitmCa = CertAuthority.loadOrCreate(new File(tmpDir, "mitm_ca"));
        CertAuthority upstreamCa = CertAuthority.loadOrCreate(new File(tmpDir, "upstream_ca"));

        SSLContext upstreamServerCtx = upstreamCa.sslContextForHost("127.0.0.1");
        SSLContext proxyTrustsUpstreamCtx = trustSingleCa(upstreamCa.getCaCertificate());
        SSLContext clientTrustsMitmCtx = trustSingleCa(mitmCa.getCaCertificate());

        // Encode response payload as Base64(GZIP(SAMPLE_TOPLOGIN))
        byte[] wirePayload = Base64.getEncoder().encode(gzip(SAMPLE_TOPLOGIN.getBytes(StandardCharsets.UTF_8)));

        // Start mock upstream HTTPS server serving both Content-Length and chunked toplogin responses
        SSLServerSocket mockServer = (SSLServerSocket) upstreamServerCtx.getServerSocketFactory()
                .createServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
        int mockPort = mockServer.getLocalPort();
        Thread serverThread = new Thread(() -> {
            while (!mockServer.isClosed()) {
                try (SSLSocket s = (SSLSocket) mockServer.accept()) {
                    InputStream in = s.getInputStream();
                    StringBuilder req = new StringBuilder();
                    int b;
                    while ((b = in.read()) != -1) {
                        req.append((char) b);
                        if (req.length() >= 4 && req.substring(req.length() - 4).equals("\r\n\r\n")) break;
                    }
                    String reqStr = req.toString();
                    OutputStream out = s.getOutputStream();
                    if (reqStr.contains("chunked=1")) {
                        String hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
                        out.write(hdr.getBytes(StandardCharsets.US_ASCII));
                        int mid = wirePayload.length / 2;
                        out.write((Integer.toHexString(mid) + "\r\n").getBytes(StandardCharsets.US_ASCII));
                        out.write(wirePayload, 0, mid);
                        out.write("\r\n".getBytes(StandardCharsets.US_ASCII));
                        out.write((Integer.toHexString(wirePayload.length - mid) + "\r\n").getBytes(StandardCharsets.US_ASCII));
                        out.write(wirePayload, mid, wirePayload.length - mid);
                        out.write("\r\n0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                    } else {
                        String hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: "
                                + wirePayload.length + "\r\nConnection: close\r\n\r\n";
                        out.write(hdr.getBytes(StandardCharsets.US_ASCII));
                        out.write(wirePayload);
                    }
                    out.flush();
                } catch (Exception ignored) {
                }
            }
        });
        serverThread.setDaemon(true);
        serverThread.start();

        // 1. Test MITM capture (captureAllHosts = true because mock server is on 127.0.0.1)
        File captureDir = new File(tmpDir, "captures");
        CountDownLatch latch = new CountDownLatch(2);
        AtomicReference<File> lastSaved = new AtomicReference<>();
        LocalMitmProxy proxy = new LocalMitmProxy(
                mitmCa, captureDir, true, proxyTrustsUpstreamCtx.getSocketFactory(),
                new LocalMitmProxy.Listener() {
                    @Override public void onLog(String message) {}
                    @Override public void onCaptured(File savedFile, FgoPayloadDecoder.DecodedCapture capture) {
                        lastSaved.set(savedFile);
                        latch.countDown();
                    }
                });
        int proxyPort = proxy.start(0);
        try {
            // Test Content-Length response
            byte[] resp1 = httpsGetViaProxy(proxyPort, mockPort, "/rongame_master/ac.php?_key=toplogin", clientTrustsMitmCtx);
            assertEquals(new String(wirePayload, StandardCharsets.US_ASCII), new String(resp1, StandardCharsets.US_ASCII),
                    "MITM Content-Length response byte-identical");

            // Test Transfer-Encoding: chunked response
            byte[] resp2 = httpsGetViaProxy(proxyPort, mockPort, "/rongame_master/ac.php?_key=toplogin&chunked=1", clientTrustsMitmCtx);
            assertEquals(new String(wirePayload, StandardCharsets.US_ASCII), new String(resp2, StandardCharsets.US_ASCII),
                    "MITM Chunked response byte-identical");

            assertTrue(latch.await(10, TimeUnit.SECONDS), "Both toplogin captures written");
            File saved = lastSaved.get();
            assertTrue(saved != null && saved.isFile(), "Captured JSON saved on disk");
            String savedText = new String(Files.readAllBytes(saved.toPath()), StandardCharsets.UTF_8);
            assertTrue(savedText.contains("测试御主") && !savedText.contains("DROP_ME"), "Saved file sanitized");

            // 2. Test selective passthrough: switch captureAllHosts=false -> 127.0.0.1 is NOT an FGO host,
            // so client MUST see upstreamCa cert directly (NOT mitmCa)!
            proxy.setCaptureAllHosts(false);
            byte[] resp3 = httpsGetViaProxy(proxyPort, mockPort, "/non-fgo", proxyTrustsUpstreamCtx);
            assertEquals(new String(wirePayload, StandardCharsets.US_ASCII), new String(resp3, StandardCharsets.US_ASCII),
                    "Non-FGO passthrough sees original upstream cert untouched");

            // 3. Test passthrough-only drain mode: even with captureAllHosts=true, client sees upstream cert untouched
            proxy.setCaptureAllHosts(true);
            proxy.setPassthroughOnly(true);
            byte[] resp4 = httpsGetViaProxy(proxyPort, mockPort, "/rongame_master/ac.php?_key=toplogin", proxyTrustsUpstreamCtx);
            assertEquals(new String(wirePayload, StandardCharsets.US_ASCII), new String(resp4, StandardCharsets.US_ASCII),
                    "Passthrough-only drain mode bypasses MITM even when captureAllHosts=true");
            System.out.println("[PASS] Live HTTPS MITM (Content-Length + Chunked) + Selective & Drain Passthrough");
        } finally {
            proxy.stop();
            mockServer.close();
        }
    }

    private static byte[] httpsGetViaProxy(int proxyPort, int targetPort, String path, SSLContext clientCtx) throws Exception {
        Proxy p = new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", proxyPort));
        URL url = new URL("https://127.0.0.1:" + targetPort + path);
        HttpsURLConnection conn = (HttpsURLConnection) url.openConnection(p);
        conn.setSSLSocketFactory(clientCtx.getSocketFactory());
        conn.setConnectTimeout(10_000);
        conn.setReadTimeout(10_000);
        assertEquals(200, conn.getResponseCode(), "HTTP 200 via proxy for " + path);
        try (InputStream in = conn.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static SSLContext trustSingleCa(X509Certificate caCert) throws Exception {
        KeyStore ks = KeyStore.getInstance(KeyStore.getDefaultType());
        ks.load(null, null);
        ks.setCertificateEntry("ca", caCert);
        TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(ks);
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, tmf.getTrustManagers(), null);
        return ctx;
    }

    private static byte[] gzip(byte[] raw) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream gos = new GZIPOutputStream(out)) {
            gos.write(raw);
        }
        return out.toByteArray();
    }

    private static String runCmd(String... cmd) throws Exception {
        Process p = new ProcessBuilder(cmd).redirectErrorStream(true).start();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = p.getInputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        }
        int code = p.waitFor();
        String s = out.toString("UTF-8");
        if (code != 0) throw new AssertionError("Command failed (" + code + "): " + String.join(" ", cmd) + "\n" + s);
        return s;
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) throw new AssertionError("Assertion failed: " + msg);
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " — expected: " + expected + ", actual: " + actual);
        }
    }

    private static void deleteRecursive(File f) {
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        f.delete();
    }
}
