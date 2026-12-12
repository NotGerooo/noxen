package noxen;

import java.lang.instrument.ClassFileTransformer;
import java.security.ProtectionDomain;
import org.objectweb.asm.*;

public final class NoxenSkinTransformer implements ClassFileTransformer {
    @Override
    public byte[] transform(ClassLoader loader, String className, Class<?> classBeingRedefined,
                            ProtectionDomain protectionDomain, byte[] classfileBuffer) {
        if (className == null) return null;
        if (!"com/mojang/authlib/services/MinecraftServicesSessionService".equals(className) &&
            !"com/mojang/authlib/yggdrasil/YggdrasilMinecraftSessionService".equals(className)) {
            return null;
        }
        try {
            ClassReader cr = new ClassReader(classfileBuffer);
            final ClassLoader targetLoader = loader != null ? loader : ClassLoader.getSystemClassLoader();
            ClassWriter cw = new ClassWriter(cr, ClassWriter.COMPUTE_MAXS | ClassWriter.COMPUTE_FRAMES) {
                @Override
                protected String getCommonSuperClass(String type1, String type2) {
                    try {
                        Class<?> c = Class.forName(type1.replace('/', '.'), false, targetLoader);
                        Class<?> d = Class.forName(type2.replace('/', '.'), false, targetLoader);
                        if (c.isAssignableFrom(d)) return type1;
                        if (d.isAssignableFrom(c)) return type2;
                        if (c.isInterface() || d.isInterface()) return "java/lang/Object";
                        do {
                            c = c.getSuperclass();
                        } while (c != null && !c.isAssignableFrom(d));
                        return c != null ? c.getName().replace('.', '/') : "java/lang/Object";
                    } catch (Throwable e) {
                        return "java/lang/Object";
                    }
                }
            };

            ClassVisitor cv = new ClassVisitor(Opcodes.ASM9, cw) {
                @Override
                public MethodVisitor visitMethod(final int access, final String name, final String descriptor,
                                                 String signature, String[] exceptions) {
                    MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                    if ("getPackedTextures".equals(name) &&
                        "(Lcom/mojang/authlib/GameProfile;)Lcom/mojang/authlib/properties/Property;".equals(descriptor)) {
                        return new MethodVisitor(Opcodes.ASM9, mv) {
                            @Override
                            public void visitCode() {
                                super.visitCode();
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, "noxen/NoxenSkinBridge",
                                        "overridePackedTextures", "(Ljava/lang/Object;)Ljava/lang/Object;", false);
                                super.visitInsn(Opcodes.DUP);
                                Label skip = new Label();
                                super.visitJumpInsn(Opcodes.IFNULL, skip);
                                super.visitTypeInsn(Opcodes.CHECKCAST, "com/mojang/authlib/properties/Property");
                                super.visitInsn(Opcodes.ARETURN);
                                super.visitLabel(skip);
                                super.visitInsn(Opcodes.POP);
                            }
                        };
                    }
                    if ("unpackTextures".equals(name) &&
                        "(Lcom/mojang/authlib/properties/Property;)Lcom/mojang/authlib/minecraft/MinecraftProfileTextures;".equals(descriptor)) {
                        return new MethodVisitor(Opcodes.ASM9, mv) {
                            @Override
                            public void visitCode() {
                                super.visitCode();
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, "noxen/NoxenSkinBridge",
                                        "overrideUnpackTextures", "(Ljava/lang/Object;)Ljava/lang/Object;", false);
                                super.visitInsn(Opcodes.DUP);
                                Label skip = new Label();
                                super.visitJumpInsn(Opcodes.IFNULL, skip);
                                super.visitTypeInsn(Opcodes.CHECKCAST, "com/mojang/authlib/minecraft/MinecraftProfileTextures");
                                super.visitInsn(Opcodes.ARETURN);
                                super.visitLabel(skip);
                                super.visitInsn(Opcodes.POP);
                            }
                        };
                    }
                    if ("getTextures".equals(name) &&
                        "(Lcom/mojang/authlib/GameProfile;Z)Ljava/util/Map;".equals(descriptor)) {
                        return new MethodVisitor(Opcodes.ASM9, mv) {
                            @Override
                            public void visitCode() {
                                super.visitCode();
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, "noxen/NoxenSkinBridge",
                                        "overrideLegacyTextures", "(Ljava/lang/Object;)Ljava/util/Map;", false);
                                super.visitInsn(Opcodes.DUP);
                                Label skip = new Label();
                                super.visitJumpInsn(Opcodes.IFNULL, skip);
                                super.visitInsn(Opcodes.ARETURN);
                                super.visitLabel(skip);
                                super.visitInsn(Opcodes.POP);
                            }
                        };
                    }
                    if ("isAllowedTextureDomain".equals(name) && "(Ljava/lang/String;)Z".equals(descriptor)) {
                        final int slot = (access & Opcodes.ACC_STATIC) != 0 ? 0 : 1;
                        return new MethodVisitor(Opcodes.ASM9, mv) {
                            @Override
                            public void visitCode() {
                                super.visitCode();
                                super.visitVarInsn(Opcodes.ALOAD, slot);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, "noxen/NoxenSkinBridge",
                                        "isLocalUrl", "(Ljava/lang/String;)Z", false);
                                Label skip = new Label();
                                super.visitJumpInsn(Opcodes.IFEQ, skip);
                                super.visitInsn(Opcodes.ICONST_1);
                                super.visitInsn(Opcodes.IRETURN);
                                super.visitLabel(skip);
                            }
                        };
                    }
                    return mv;
                }
            };

            cr.accept(cv, ClassReader.EXPAND_FRAMES);
            return cw.toByteArray();
        } catch (Throwable t) {
            t.printStackTrace();
            return null;
        }
    }
}