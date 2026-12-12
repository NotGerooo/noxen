package noxen;

import java.io.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

public final class NoxenSkinBridge {
    private static volatile int serverPort = -1;
    private static volatile Path skinsDir;
    private static volatile Path capesDir;

    public static void init(String baseDirStr) {
        if (baseDirStr == null || baseDirStr.trim().isEmpty()) return;
        Path base = Paths.get(baseDirStr);
        skinsDir = base.resolve("skins");
        capesDir = base.resolve("capes");
        startHttpServer();
    }

    private static synchronized void startHttpServer() {
        if (serverPort > 0) return;
        try {
            final ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            serverPort = server.getLocalPort();
            System.out.println("[NoxenSkin] HTTP activo en 127.0.0.1:" + serverPort + " -> " + skinsDir);
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    while (!server.isClosed()) {
                        try {
                            final Socket sock = server.accept();
                            Thread worker = new Thread(new Runnable() {
                                @Override
                                public void run() {
                                    handleRequest(sock);
                                }
                            }, "NoxenSkinHttpWorker");
                            worker.setDaemon(true);
                            worker.start();
                        } catch (IOException ignored) {
                        }
                    }
                }
            }, "NoxenSkinHttpServer");
            t.setDaemon(true);
            t.start();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private static void handleRequest(Socket sock) {
        try (Socket s = sock;
             BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII));
             OutputStream out = s.getOutputStream()) {
            String line = reader.readLine();
            if (line == null) return;
            while (true) {
                String hdr = reader.readLine();
                if (hdr == null || hdr.isEmpty()) break;
            }
            String[] parts = line.split(" ");
            if (parts.length < 2) {
                writeStatus(out, 400, new byte[0]);
                return;
            }
            String path = parts[1];
            int qIdx = path.indexOf('?');
            if (qIdx >= 0) path = path.substring(0, qIdx);

            // /skin/<user>/<hash>.png or /cape/<user>/<hash>.png
            String[] segs = path.split("/");
            if (segs.length < 3) {
                writeStatus(out, 404, new byte[0]);
                return;
            }
            String kind = segs[1];
            String user = URLDecoder.decode(segs[2], "UTF-8");
            Path dir = "cape".equals(kind) ? capesDir : "skin".equals(kind) ? skinsDir : null;
            Path file = findPng(dir, user);
            if (file == null) {
                writeStatus(out, 404, new byte[0]);
                return;
            }
            byte[] bytes = Files.readAllBytes(file);
            writeStatus(out, 200, bytes);
        } catch (Exception ignored) {
        }
    }

    private static void writeStatus(OutputStream out, int code, byte[] body) throws IOException {
        String status = code == 200 ? "200 OK" : code == 400 ? "400 Bad Request" : "404 Not Found";
        String headers = "HTTP/1.1 " + status + "\r\n" +
                "Content-Type: image/png\r\n" +
                "Content-Length: " + body.length + "\r\n" +
                "Cache-Control: no-cache\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (body.length > 0) out.write(body);
        out.flush();
    }

    private static Path findPng(Path dir, String username) {
        if (dir == null || username == null || username.isEmpty() || !Files.isDirectory(dir)) return null;
        if (username.contains("..") || username.contains("/") || username.contains("\\")) return null;
        Path exact = dir.resolve(username + ".png");
        if (Files.isRegularFile(exact)) return exact;
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.png")) {
            String target = (username + ".png").toLowerCase(Locale.ROOT);
            for (Path p : ds) {
                if (p.getFileName().toString().toLowerCase(Locale.ROOT).equals(target)) {
                    return p;
                }
            }
        } catch (IOException ignored) {
        }
        return null;
    }

    private static boolean isSlimModel(String username) {
        if (skinsDir == null || username == null) return false;
        Path meta = skinsDir.resolve(username + ".meta.json");
        if (!Files.isRegularFile(meta)) {
            meta = skinsDir.resolve(username.toLowerCase(Locale.ROOT) + ".meta.json");
        }
        if (!Files.isRegularFile(meta)) return false;
        try {
            String txt = new String(Files.readAllBytes(meta), StandardCharsets.UTF_8);
            return txt.contains("\"slim\"");
        } catch (Exception e) {
            return false;
        }
    }

    private static String sha1Short(Path file) {
        try {
            byte[] b = Files.readAllBytes(file);
            byte[] d = MessageDigest.getInstance("SHA-1").digest(b);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < Math.min(8, d.length); i++) {
                sb.append(String.format("%02x", d[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(System.currentTimeMillis());
        }
    }

    private static String extractProfileName(Object profile) {
        if (profile == null) return null;
        try {
            return (String) profile.getClass().getMethod("name").invoke(profile);
        } catch (Exception e) {
            try {
                return (String) profile.getClass().getMethod("getName").invoke(profile);
            } catch (Exception ex) {
                return null;
            }
        }
    }

    private static String extractProfileUuid(Object profile) {
        if (profile == null) return "00000000000000000000000000000000";
        try {
            Object u = profile.getClass().getMethod("id").invoke(profile);
            return u != null ? u.toString().replace("-", "") : "00000000000000000000000000000000";
        } catch (Exception e) {
            try {
                Object u = profile.getClass().getMethod("getId").invoke(profile);
                return u != null ? u.toString().replace("-", "") : "00000000000000000000000000000000";
            } catch (Exception ex) {
                return "00000000000000000000000000000000";
            }
        }
    }

    private static String[] resolveLocalUrls(String username) {
        if (serverPort <= 0 || username == null) return null;
        Path skinFile = findPng(skinsDir, username);
        Path capeFile = findPng(capesDir, username);
        if (skinFile == null && capeFile == null) return null;
        String encUser;
        try {
            encUser = URLEncoder.encode(username, "UTF-8");
        } catch (Exception e) {
            encUser = username;
        }
        String skinUrl = skinFile != null
                ? "http://127.0.0.1:" + serverPort + "/skin/" + encUser + "/" + sha1Short(skinFile) + ".png"
                : null;
        String capeUrl = capeFile != null
                ? "http://127.0.0.1:" + serverPort + "/cape/" + encUser + "/" + sha1Short(capeFile) + ".png"
                : null;
        String model = isSlimModel(username) ? "slim" : "default";
        return new String[]{ skinUrl, model, capeUrl };
    }

    public static Object overridePackedTextures(Object profile) {
        try {
            String name = extractProfileName(profile);
            String[] urls = resolveLocalUrls(name);
            if (urls == null) return null;
            System.out.println("[NoxenSkin] Aplicando skin/capa local para: " + name);

            StringBuilder tex = new StringBuilder();
            if (urls[0] != null) {
                tex.append("\"SKIN\":{\"url\":\"").append(urls[0]).append("\"");
                if ("slim".equals(urls[1])) {
                    tex.append(",\"metadata\":{\"model\":\"slim\"}");
                }
                tex.append("}");
            }
            if (urls[2] != null) {
                if (tex.length() > 0) tex.append(",");
                tex.append("\"CAPE\":{\"url\":\"").append(urls[2]).append("\"}");
            }

            String json = "{\"timestamp\":" + System.currentTimeMillis() +
                    ",\"profileId\":\"" + extractProfileUuid(profile) + "\"" +
                    ",\"profileName\":\"" + name + "\"" +
                    ",\"textures\":{" + tex.toString() + "}}";
            String b64 = Base64.getEncoder().encodeToString(json.getBytes(StandardCharsets.UTF_8));

            ClassLoader cl = profile.getClass().getClassLoader();
            Class<?> propClass = Class.forName("com.mojang.authlib.properties.Property", false, cl);
            Constructor<?> ctor = propClass.getConstructor(String.class, String.class, String.class);
            return ctor.newInstance("textures", b64, "noxen");
        } catch (Throwable t) {
            return null;
        }
    }

    public static Object overrideUnpackTextures(Object prop) {
        if (prop == null) return null;
        try {
            ClassLoader cl = prop.getClass().getClassLoader();
            String sig;
            try {
                sig = (String) prop.getClass().getMethod("signature").invoke(prop);
            } catch (Exception e) {
                sig = (String) prop.getClass().getMethod("getSignature").invoke(prop);
            }
            if (!"noxen".equals(sig)) return null;

            String val;
            try {
                val = (String) prop.getClass().getMethod("value").invoke(prop);
            } catch (Exception e) {
                val = (String) prop.getClass().getMethod("getValue").invoke(prop);
            }
            if (val == null) return null;

            String json = new String(Base64.getDecoder().decode(val), StandardCharsets.UTF_8);
            String skinUrl = extractJsonUrl(json, "\"SKIN\":{");
            String capeUrl = extractJsonUrl(json, "\"CAPE\":{");
            boolean slim = json.contains("\"model\":\"slim\"");

            Class<?> texClass = Class.forName("com.mojang.authlib.minecraft.MinecraftProfileTexture", false, cl);
            Constructor<?> texCtor = texClass.getConstructor(String.class, Map.class);

            Object skinTex = null;
            if (skinUrl != null) {
                Map<String, String> meta = slim ? Collections.singletonMap("model", "slim") : Collections.emptyMap();
                skinTex = texCtor.newInstance(skinUrl, meta);
            }
            Object capeTex = capeUrl != null ? texCtor.newInstance(capeUrl, Collections.emptyMap()) : null;

            Class<?> sigEnum = Class.forName("com.mojang.authlib.SignatureState", false, cl);
            Object signedVal = Enum.valueOf((Class<Enum>) sigEnum, "SIGNED");
            Class<?> texturesClass = Class.forName("com.mojang.authlib.minecraft.MinecraftProfileTextures", false, cl);
            Constructor<?> texturesCtor = texturesClass.getConstructor(texClass, texClass, texClass, sigEnum);
            return texturesCtor.newInstance(skinTex, capeTex, null, signedVal);
        } catch (Throwable t) {
            return null;
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    public static Map overrideLegacyTextures(Object profile) {
        try {
            String name = extractProfileName(profile);
            String[] urls = resolveLocalUrls(name);
            if (urls == null) return null;
            System.out.println("[NoxenSkin] Aplicando skin/capa local para: " + name);

            ClassLoader cl = profile.getClass().getClassLoader();
            Class<?> texClass = Class.forName("com.mojang.authlib.minecraft.MinecraftProfileTexture", false, cl);
            Class<?> typeEnum = Class.forName("com.mojang.authlib.minecraft.MinecraftProfileTexture$Type", false, cl);
            Constructor<?> texCtor = texClass.getConstructor(String.class, Map.class);

            Map map = new HashMap();
            if (urls[0] != null) {
                Object skinType = Enum.valueOf((Class<Enum>) typeEnum, "SKIN");
                Map<String, String> meta = "slim".equals(urls[1])
                        ? Collections.singletonMap("model", "slim")
                        : Collections.emptyMap();
                map.put(skinType, texCtor.newInstance(urls[0], meta));
            }
            if (urls[2] != null) {
                Object capeType = Enum.valueOf((Class<Enum>) typeEnum, "CAPE");
                map.put(capeType, texCtor.newInstance(urls[2], Collections.emptyMap()));
            }
            return map;
        } catch (Throwable t) {
            return null;
        }
    }

    public static boolean isLocalUrl(String url) {
        return url != null && url.startsWith("http://127.0.0.1:");
    }

    private static String extractJsonUrl(String json, String marker) {
        int idx = json.indexOf(marker);
        if (idx < 0) return null;
        int uIdx = json.indexOf("\"url\":\"", idx);
        if (uIdx < 0) return null;
        int start = uIdx + 7;
        int end = json.indexOf('"', start);
        return end > start ? json.substring(start, end) : null;
    }
}