import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;

/** Domain-separated desktop receipt. No key material leaves the release job. */
class SignDesktop {
    public static void main(String[] args) throws Exception {
        var env = System.getenv();
        var store = KeyStore.getInstance(Path.of(env.get("WUT_KEYSTORE_PATH")).toFile(),
                                         env.get("WUT_KEYSTORE_PASSWORD").toCharArray());
        var alias = env.get("WUT_KEY_ALIAS");
        var cert = store.getCertificate(alias);
        var digest = MessageDigest.getInstance("SHA-256");
        var hex = HexFormat.of();
        var fingerprint = hex.formatHex(digest.digest(cert.getEncoded()));
        if (!fingerprint.equals("ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71"))
            throw new SecurityException("Wrong release certificate");
        var key = (PrivateKey) store.getKey(alias, env.get("WUT_KEY_PASSWORD").toCharArray());
        var signature = Signature.getInstance("SHA256with" + (key.getAlgorithm().equals("EC") ? "ECDSA" : "RSA"));
        var files = new StringJoiner(",");
        for (var suffix : List.of("-setup.exe", "-portable.exe", ".AppImage", ".deb")) {
            var file = "wut-browser-0.1.7" + suffix;
            var path = Path.of("distribution", file);
            if (Files.size(path) < 1_000_000) throw new SecurityException("Incomplete desktop artifact");
            try (var in = Files.newInputStream(path)) {
                in.transferTo(new DigestOutputStream(java.io.OutputStream.nullOutputStream(), digest));
            }
            files.add("\"" + file + "\":\"" + hex.formatHex(digest.digest()) + "\"");
        }
        var body = ("{\"format\":\"wut-desktop-v1\",\"version\":\"0.1.7\",\"files\":{" + files + "}}")
                   .getBytes(StandardCharsets.UTF_8);
        signature.initSign(key);
        signature.update(body);
        var signed = signature.sign();
        signature.initVerify(cert);
        signature.update(body);
        if (!signature.verify(signed)) throw new SecurityException("Desktop signature mismatch");
        var encoder = Base64.getEncoder();
        Files.writeString(Path.of("distribution/desktop-update.json"),
            "{\"certificate\":\"" + encoder.encodeToString(cert.getEncoded()) +
            "\",\"payload\":\"" + encoder.encodeToString(body) +
            "\",\"signature\":\"" + encoder.encodeToString(signed) + "\"}\n");
    }
}
