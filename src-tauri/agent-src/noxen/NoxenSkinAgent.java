package noxen;

import java.io.File;
import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.net.URL;
import java.net.URLClassLoader;

public final class NoxenSkinAgent {
    public static void premain(String agentArgs, Instrumentation inst) {
        try {
            String skinDir = System.getProperty("noxen.skinDir");
            if (skinDir == null || skinDir.isEmpty()) skinDir = agentArgs;

            try {
                Class<?> bridgeCls = Class.forName("noxen.NoxenSkinBridge", true, null);
                bridgeCls.getMethod("init", String.class).invoke(null, skinDir);
            } catch (Throwable t) {
                try {
                    Class<?> bridgeCls = Class.forName("noxen.NoxenSkinBridge");
                    bridgeCls.getMethod("init", String.class).invoke(null, skinDir);
                } catch (Throwable t2) {
                    System.err.println("[NoxenSkin] No se pudo inicializar NoxenSkinBridge: " + t2);
                }
            }

            String asmProp = System.getProperty("noxen.asmJar");
            File asmJar;
            if (asmProp != null && !asmProp.isEmpty()) {
                asmJar = new File(asmProp);
            } else {
                File agentJar = new File(NoxenSkinAgent.class.getProtectionDomain().getCodeSource().getLocation().toURI());
                asmJar = new File(agentJar.getParentFile(), "noxen-asm.jar");
            }

            if (!asmJar.exists()) {
                System.err.println("[NoxenSkin] No se encontro noxen-asm.jar: " + asmJar);
                return;
            }

            URLClassLoader asmLoader = new URLClassLoader(
                    new URL[]{ asmJar.toURI().toURL() },
                    NoxenSkinAgent.class.getClassLoader()
            );
            Class<?> transformerCls = Class.forName("noxen.NoxenSkinTransformer", true, asmLoader);
            ClassFileTransformer transformer = (ClassFileTransformer) transformerCls.getDeclaredConstructor().newInstance();
            inst.addTransformer(transformer, false);
            System.out.println("[NoxenSkin] Agente universal registrado correctamente.");
        } catch (Throwable t) {
            System.err.println("[NoxenSkin] Error en premain:");
            t.printStackTrace();
        }
    }
}