package local.chaldea.archive;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.math.BigInteger;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.text.SimpleDateFormat;
import java.util.Base64;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;

/**
 * Pure-Java X.509 v3 Root CA and per-host leaf certificate generator (no third-party crypto JARs).
 * Produces Android 10-16 Conscrypt-compliant certificates with BasicConstraints, KeyUsage, EKU, and SAN.
 */
public final class CertAuthority {
    private static final String CA_CN = "Chaldea Local Capture CA";
    private static final String CA_ORG = "fgo-chaldea-kit";
    private static final byte[] OID_RSA_SHA256 = oid(1, 2, 840, 113549, 1, 1, 11);
    private static final byte[] OID_CN = oid(2, 5, 4, 3);
    private static final byte[] OID_O = oid(2, 5, 4, 10);
    private static final byte[] OID_SKI = oid(2, 5, 29, 14);
    private static final byte[] OID_KEY_USAGE = oid(2, 5, 29, 15);
    private static final byte[] OID_SAN = oid(2, 5, 29, 17);
    private static final byte[] OID_BASIC_CONSTRAINTS = oid(2, 5, 29, 19);
    private static final byte[] OID_AKI = oid(2, 5, 29, 35);
    private static final byte[] OID_EKU = oid(2, 5, 29, 37);
    private static final byte[] OID_SERVER_AUTH = oid(1, 3, 6, 1, 5, 5, 7, 3, 1);

    private final SecureRandom random = new SecureRandom();
    private final PrivateKey caKey;
    private final X509Certificate caCert;
    private final byte[] caSubjectDer;
    private final byte[] caSki;
    private final byte[] caCertPemBytes;
    private final String androidCertFilename;
    private final String certPemSha256;
    private final KeyPair sharedLeafKeyPair;
    private final ConcurrentHashMap<String, SSLContext> hostContexts = new ConcurrentHashMap<>();

    private CertAuthority(
            PrivateKey caKey,
            X509Certificate caCert,
            byte[] caSubjectDer,
            byte[] caSki,
            byte[] caCertPemBytes) throws Exception {
        this.caKey = caKey;
        this.caCert = caCert;
        this.caSubjectDer = caSubjectDer;
        this.caSki = caSki;
        this.caCertPemBytes = caCertPemBytes;
        this.androidCertFilename = computeSubjectHashOld(caSubjectDer) + ".0";
        this.certPemSha256 = sha256Hex(caCertPemBytes);
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("RSA");
        kpg.initialize(2048, random);
        this.sharedLeafKeyPair = kpg.generateKeyPair();
    }

    public static CertAuthority loadOrCreate(File storeDir) throws Exception {
        if (!storeDir.exists() && !storeDir.mkdirs()) {
            throw new IOException("Cannot create CA directory: " + storeDir);
        }
        File keyFile = new File(storeDir, "ca_key.der");
        File certFile = new File(storeDir, "ca_cert.der");
        File pemFile = new File(storeDir, "ca_cert.pem");

        if (keyFile.isFile() && certFile.isFile() && pemFile.isFile()) {
            try {
                byte[] keyBytes = readAll(keyFile);
                byte[] certBytes = readAll(certFile);
                byte[] pemBytes = readAll(pemFile);
                PrivateKey key = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(keyBytes));
                X509Certificate cert = parseCert(certBytes);
                cert.checkValidity();
                byte[] subjectDer = cert.getSubjectX500Principal().getEncoded();
                byte[] ski = sha1(extractPublicKeyBitString(cert.getPublicKey().getEncoded()));
                return new CertAuthority(key, cert, subjectDer, ski, pemBytes);
            } catch (Exception ignored) {
                // Regenerate if expired or corrupted.
            }
        }

        SecureRandom rng = new SecureRandom();
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("RSA");
        kpg.initialize(2048, rng);
        KeyPair kp = kpg.generateKeyPair();

        byte[] subjectDer = buildName(CA_ORG, CA_CN);
        byte[] spki = kp.getPublic().getEncoded();
        byte[] ski = sha1(extractPublicKeyBitString(spki));

        long now = System.currentTimeMillis();
        Date notBefore = new Date(now - 86400_000L);
        Date notAfter = new Date(now + 3650L * 86400_000L);

        ByteArrayOutputStream exts = new ByteArrayOutputStream();
        // BasicConstraints: CA=TRUE (critical)
        exts.write(extension(OID_BASIC_CONSTRAINTS, true, derSeq(new byte[]{0x01, 0x01, (byte) 0xFF})));
        // KeyUsage: keyCertSign (bit 5 = 0x04) | cRLSign (bit 6 = 0x02) -> 0x06, 1 unused bit (critical)
        exts.write(extension(OID_KEY_USAGE, true, derBitString(new byte[]{0x06}, 1)));
        // SubjectKeyIdentifier
        exts.write(extension(OID_SKI, false, derOctetString(ski)));

        byte[] certDer = signCertificate(
                positiveSerial(rng),
                subjectDer,
                subjectDer,
                notBefore,
                notAfter,
                spki,
                exts.toByteArray(),
                kp.getPrivate()
        );
        X509Certificate cert = parseCert(certDer);
        byte[] pemBytes = toPem(certDer).getBytes(StandardCharsets.US_ASCII);

        writePrivate(keyFile, kp.getPrivate().getEncoded());
        writePrivate(certFile, certDer);
        writePrivate(pemFile, pemBytes);

        return new CertAuthority(kp.getPrivate(), cert, subjectDer, ski, pemBytes);
    }

    public X509Certificate getCaCertificate() {
        return caCert;
    }

    public byte[] getCaCertPemBytes() {
        return caCertPemBytes.clone();
    }

    public String getAndroidCertFilename() {
        return androidCertFilename;
    }

    public String getCertPemSha256() {
        return certPemSha256;
    }

    public SSLContext sslContextForHost(String rawHost) throws Exception {
        String host = normalizeHost(rawHost);
        SSLContext cached = hostContexts.get(host);
        if (cached != null) return cached;

        X509Certificate leaf = issueLeafCert(host);
        KeyStore ks = KeyStore.getInstance("PKCS12");
        ks.load(null, null);
        char[] pass = "chaldea".toCharArray();
        ks.setKeyEntry("leaf", sharedLeafKeyPair.getPrivate(), pass, new Certificate[]{leaf, caCert});
        KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(ks, pass);

        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(kmf.getKeyManagers(), null, random);
        SSLContext prev = hostContexts.putIfAbsent(host, ctx);
        return prev != null ? prev : ctx;
    }

    public X509Certificate issueLeafCert(String rawHost) throws Exception {
        String host = normalizeHost(rawHost);
        byte[] leafSubject = buildName(null, host);
        byte[] spki = sharedLeafKeyPair.getPublic().getEncoded();

        long now = System.currentTimeMillis();
        Date notBefore = new Date(now - 86400_000L);
        // Keep leaf cert <= 365 days for Android 10-16 Conscrypt validity requirements.
        Date notAfter = new Date(now + 365L * 86400_000L);

        ByteArrayOutputStream exts = new ByteArrayOutputStream();
        // BasicConstraints: CA=FALSE (critical)
        exts.write(extension(OID_BASIC_CONSTRAINTS, true, derSeq(new byte[0])));
        // KeyUsage: digitalSignature (0x80) | keyEncipherment (0x20) = 0xA0, 5 unused bits (critical)
        exts.write(extension(OID_KEY_USAGE, true, derBitString(new byte[]{(byte) 0xA0}, 5)));
        // ExtendedKeyUsage: id-kp-serverAuth
        exts.write(extension(OID_EKU, false, derSeq(OID_SERVER_AUTH)));
        // SubjectAltName: DNS or IP
        exts.write(extension(OID_SAN, false, buildSanExtension(host)));
        // AuthorityKeyIdentifier: keyIdentifier [0] IMPLICIT
        exts.write(extension(OID_AKI, false, derSeq(derTag(0x80, caSki))));

        byte[] certDer = signCertificate(
                positiveSerial(random),
                caSubjectDer,
                leafSubject,
                notBefore,
                notAfter,
                spki,
                exts.toByteArray(),
                caKey
        );
        return parseCert(certDer);
    }

    private static String normalizeHost(String host) {
        if (host == null) return "localhost";
        String h = host.trim().toLowerCase(Locale.US);
        if (h.startsWith("[") && h.endsWith("]")) {
            h = h.substring(1, h.length() - 1);
        }
        return h.isEmpty() ? "localhost" : h;
    }

    private static byte[] buildSanExtension(String host) throws IOException {
        byte[] ipBytes = parseLiteralIp(host);
        if (ipBytes != null) {
            return derSeq(derTag(0x87, ipBytes)); // [7] iPAddress
        }
        return derSeq(derTag(0x82, host.getBytes(StandardCharsets.US_ASCII))); // [2] dNSName
    }

    private static byte[] parseLiteralIp(String host) {
        if (host.matches("^[0-9.]+$") || host.contains(":")) {
            try {
                return InetAddress.getByName(host).getAddress();
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }

    private static byte[] signCertificate(
            BigInteger serial,
            byte[] issuerDer,
            byte[] subjectDer,
            Date notBefore,
            Date notAfter,
            byte[] subjectPublicKeyInfoDer,
            byte[] extensionsInnerDer,
            PrivateKey signingKey) throws Exception {
        byte[] sigAlg = derSeq(concat(OID_RSA_SHA256, new byte[]{0x05, 0x00}));

        ByteArrayOutputStream tbs = new ByteArrayOutputStream();
        // version [0] EXPLICIT INTEGER v3 (2)
        tbs.write(derTag(0xA0, derInteger(BigInteger.valueOf(2))));
        // serialNumber
        tbs.write(derInteger(serial));
        // signature algorithm
        tbs.write(sigAlg);
        // issuer
        tbs.write(issuerDer);
        // validity
        tbs.write(derSeq(concat(derTime(notBefore), derTime(notAfter))));
        // subject
        tbs.write(subjectDer);
        // subjectPublicKeyInfo
        tbs.write(subjectPublicKeyInfoDer);
        // extensions [3] EXPLICIT SEQUENCE
        tbs.write(derTag(0xA3, derSeq(extensionsInnerDer)));

        byte[] tbsBytes = derSeq(tbs.toByteArray());

        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(signingKey);
        signer.update(tbsBytes);
        byte[] sigBytes = signer.sign();

        ByteArrayOutputStream cert = new ByteArrayOutputStream();
        cert.write(tbsBytes);
        cert.write(sigAlg);
        cert.write(derBitString(sigBytes, 0));
        return derSeq(cert.toByteArray());
    }

    private static X509Certificate parseCert(byte[] der) throws Exception {
        CertificateFactory cf = CertificateFactory.getInstance("X.509");
        return (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(der));
    }

    private static BigInteger positiveSerial(SecureRandom rng) {
        byte[] bytes = new byte[16];
        rng.nextBytes(bytes);
        bytes[0] = (byte) ((bytes[0] & 0x7F) | 0x01);
        return new BigInteger(1, bytes);
    }

    private static byte[] buildName(String org, String cn) throws IOException {
        ByteArrayOutputStream rdns = new ByteArrayOutputStream();
        if (org != null && !org.isEmpty()) {
            rdns.write(derSet(derSeq(concat(OID_O, derUtf8(org)))));
        }
        rdns.write(derSet(derSeq(concat(OID_CN, derUtf8(cn)))));
        return derSeq(rdns.toByteArray());
    }

    private static byte[] extension(byte[] oidBytes, boolean critical, byte[] valueDer) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(oidBytes);
        if (critical) {
            out.write(new byte[]{0x01, 0x01, (byte) 0xFF});
        }
        out.write(derOctetString(valueDer));
        return derSeq(out.toByteArray());
    }

    private static byte[] extractPublicKeyBitString(byte[] spki) throws IOException {
        // SPKI = SEQUENCE { AlgorithmIdentifier SEQUENCE, subjectPublicKey BIT STRING }
        int idx = 0;
        if (spki[idx++] != 0x30) throw new IOException("Invalid SPKI");
        idx = skipLength(spki, idx);
        // Skip AlgorithmIdentifier
        if (spki[idx++] != 0x30) throw new IOException("Invalid SPKI alg");
        int[] algLen = readLength(spki, idx);
        idx = algLen[1] + algLen[0];
        // Read BIT STRING
        if (spki[idx++] != 0x03) throw new IOException("Invalid SPKI bitstring");
        int[] bsLen = readLength(spki, idx);
        int start = bsLen[1] + 1; // skip unused-bits byte
        int len = bsLen[0] - 1;
        byte[] keyBits = new byte[len];
        System.arraycopy(spki, start, keyBits, 0, len);
        return keyBits;
    }

    private static int skipLength(byte[] b, int offset) {
        return readLength(b, offset)[1];
    }

    private static int[] readLength(byte[] b, int offset) {
        int first = b[offset++] & 0xFF;
        if (first < 0x80) return new int[]{first, offset};
        int count = first & 0x7F;
        int len = 0;
        for (int i = 0; i < count; i++) {
            len = (len << 8) | (b[offset++] & 0xFF);
        }
        return new int[]{len, offset};
    }

    /** OpenSSL X509_NAME_hash_old: MD5(subjectDER)[0..3] little-endian hex. */
    public static String computeSubjectHashOld(byte[] subjectDer) throws Exception {
        byte[] md5 = MessageDigest.getInstance("MD5").digest(subjectDer);
        long val = ((long) (md5[0] & 0xFF))
                | (((long) (md5[1] & 0xFF)) << 8)
                | (((long) (md5[2] & 0xFF)) << 16)
                | (((long) (md5[3] & 0xFF)) << 24);
        return String.format(Locale.US, "%08x", val);
    }

    public static String sha256Hex(byte[] data) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02x", b & 0xFF));
        }
        return sb.toString();
    }

    private static byte[] sha1(byte[] data) throws Exception {
        return MessageDigest.getInstance("SHA-1").digest(data);
    }

    public static String toPem(byte[] der) {
        String b64 = Base64.getMimeEncoder(64, new byte[]{'\n'}).encodeToString(der);
        return "-----BEGIN CERTIFICATE-----\n" + b64 + "\n-----END CERTIFICATE-----\n";
    }

    private static byte[] derTime(Date d) {
        SimpleDateFormat utc = new SimpleDateFormat("yyMMddHHmmss'Z'", Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        SimpleDateFormat yearFmt = new SimpleDateFormat("yyyy", Locale.US);
        yearFmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        int year = Integer.parseInt(yearFmt.format(d));
        if (year >= 2050) {
            SimpleDateFormat gen = new SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US);
            gen.setTimeZone(TimeZone.getTimeZone("UTC"));
            return derTag(0x18, gen.format(d).getBytes(StandardCharsets.US_ASCII));
        }
        return derTag(0x17, utc.format(d).getBytes(StandardCharsets.US_ASCII));
    }

    private static byte[] derInteger(BigInteger v) {
        return derTag(0x02, v.toByteArray());
    }

    private static byte[] derBitString(byte[] content, int unusedBits) {
        byte[] out = new byte[content.length + 1];
        out[0] = (byte) unusedBits;
        System.arraycopy(content, 0, out, 1, content.length);
        return derTag(0x03, out);
    }

    private static byte[] derOctetString(byte[] content) {
        return derTag(0x04, content);
    }

    private static byte[] derUtf8(String s) {
        return derTag(0x0C, s.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] derSeq(byte[] content) {
        return derTag(0x30, content);
    }

    private static byte[] derSet(byte[] content) {
        return derTag(0x31, content);
    }

    private static byte[] derTag(int tag, byte[] content) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(content.length + 6);
        out.write(tag);
        int len = content.length;
        if (len < 0x80) {
            out.write(len);
        } else {
            int nBytes = (len <= 0xFF) ? 1 : (len <= 0xFFFF) ? 2 : (len <= 0xFFFFFF) ? 3 : 4;
            out.write(0x80 | nBytes);
            for (int i = nBytes - 1; i >= 0; i--) {
                out.write((len >> (8 * i)) & 0xFF);
            }
        }
        out.write(content, 0, content.length);
        return out.toByteArray();
    }

    private static byte[] oid(int... arcs) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(arcs[0] * 40 + arcs[1]);
        for (int i = 2; i < arcs.length; i++) {
            int v = arcs[i];
            byte[] buf = new byte[5];
            int pos = 4;
            buf[pos] = (byte) (v & 0x7F);
            v >>>= 7;
            while (v > 0) {
                buf[--pos] = (byte) ((v & 0x7F) | 0x80);
                v >>>= 7;
            }
            out.write(buf, pos, 5 - pos);
        }
        return derTag(0x06, out.toByteArray());
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] r = new byte[a.length + b.length];
        System.arraycopy(a, 0, r, 0, a.length);
        System.arraycopy(b, 0, r, a.length, b.length);
        return r;
    }

    private static byte[] readAll(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static void writePrivate(File f, byte[] data) throws IOException {
        File tmp = new File(f.getParentFile(), f.getName() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(data);
        }
        //noinspection ResultOfMethodCallIgnored
        tmp.setReadable(false, false);
        //noinspection ResultOfMethodCallIgnored
        tmp.setReadable(true, true);
        //noinspection ResultOfMethodCallIgnored
        tmp.setWritable(false, false);
        //noinspection ResultOfMethodCallIgnored
        tmp.setWritable(true, true);
        if (!tmp.renameTo(f)) {
            throw new IOException("Failed to rename " + tmp + " -> " + f);
        }
    }
}
