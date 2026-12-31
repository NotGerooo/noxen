import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractModVersion,
  shouldOfferModUpdate,
  pickBestUpdateCandidate,
  isStrictlyNewerThanExisting
} from "../src/modUpdateLogic.ts";

test("misma version y distinto archivo con fecha mas nueva NO avisa", () => {
  const installed = { versionLabel: "0.6.13", fileName: "sodium-fabric-0.6.13+mc1.21.4.jar", sha1: "aaaa1111" };
  const candidate = { id: "999999", version_number: "Sodium 0.6.13 for Fabric 1.21.4", primary_filename: "sodium-0.6.13-fabric-1.21.4-repack.jar", game_versions: ["1.21.4"], loaders: ["fabric"], sha1: "bbbb2222", date_published: "2026-12-30T00:00:00Z", source: "curseforge" as const };
  assert.equal(shouldOfferModUpdate(installed, candidate, "1.21.4", "Fabric", "mod"), false);
});

test("version mayor (1.10 > 1.9 y con MC delante) SI avisa", () => {
  assert.equal(shouldOfferModUpdate({ versionLabel: "1.9", fileName: "mymod-fabric-1.9+mc1.21.4.jar" }, { id: "2", version_number: "1.10", primary_filename: "mymod-fabric-1.10+mc1.21.4.jar", game_versions: ["1.21.4"], loaders: ["fabric"] }, "1.21.4", "Fabric", "mod"), true);
  assert.equal(shouldOfferModUpdate({ versionLabel: "19.21.0.247", fileName: "jei-1.21.1-neoforge-19.21.0.247.jar" }, { id: "3", version_number: "jei-1.21.1-neoforge-19.22.0.1", primary_filename: "jei-1.21.1-neoforge-19.22.0.1.jar", game_versions: ["1.21.1"], loaders: ["neoforge"] }, "1.21.1", "NeoForge", "mod"), true);
});

test("version menor NO avisa", () => {
  assert.equal(shouldOfferModUpdate({ versionLabel: "1.10", fileName: "mymod-1.10-fabric-1.21.4.jar" }, { id: "4", version_number: "MyMod 1.9 Fabric 1.21.4", primary_filename: "mymod-1.9-fabric-1.21.4.jar", game_versions: ["1.21.4"], loaders: ["fabric"] }, "1.21.4", "Fabric", "mod"), false);
});

test("otro loader o distinta version de MC NO avisa", () => {
  const inst = { versionLabel: "1.0.0", fileName: "cool-1.0.0-fabric.jar" };
  assert.equal(shouldOfferModUpdate(inst, { id: "5", version_number: "2.0.0", primary_filename: "cool-2.0.0-neoforge.jar", game_versions: ["1.21.4"], loaders: ["neoforge"] }, "1.21.4", "Fabric", "mod"), false);
  assert.equal(shouldOfferModUpdate(inst, { id: "6", version_number: "2.0.0", primary_filename: "cool-2.0.0-fabric.jar", game_versions: ["1.21.1"], loaders: ["fabric"] }, "1.21.4", "Fabric", "mod"), false);
});

test("hash o fingerprint igual NO avisa y version ambigua NO avisa", () => {
  assert.equal(shouldOfferModUpdate({ versionLabel: "1.0", fileName: "a-1.0.jar", sha1: "ABCD" }, { id: "7", version_number: "2.0", primary_filename: "a-2.0.jar", game_versions: ["1.21.4"], loaders: ["fabric"], sha1: "abcd" }, "1.21.4", "Fabric", "mod"), false);
  assert.equal(shouldOfferModUpdate({ versionLabel: "1.0", fileName: "a-1.0.jar", fileFingerprint: 12345 }, { id: "8", version_number: "2.0", primary_filename: "a-2.0.jar", game_versions: ["1.21.4"], loaders: ["fabric"], file_fingerprint: 12345 }, "1.21.4", "Fabric", "mod"), false);
  assert.equal(extractModVersion("coolmod-1.21.4.jar", "1.21.4"), null);
  assert.equal(extractModVersion("coolmod-latest-fabric.jar", "1.21.4"), null);
});

test("CurseForge no sobrescribe Modrinth con igual o menor version y pickBest elige la mayor", () => {
  const mrExisting = { versionNumber: "1.5.0", fileName: "mod-1.5.0+mc1.21.4.jar" };
  assert.equal(isStrictlyNewerThanExisting({ version_number: "Mod 1.5.0", primary_filename: "mod-1.5.0-fabric.jar" }, mrExisting, "1.21.4"), false);
  assert.equal(isStrictlyNewerThanExisting({ version_number: "Mod 1.6.0", primary_filename: "mod-1.6.0-fabric.jar" }, mrExisting, "1.21.4"), true);
  const best = pickBestUpdateCandidate({ versionLabel: "1.2.0", fileName: "mod-1.2.0-fabric.jar" }, [
    { id: "a", version_number: "1.2.1-beta.2", primary_filename: "mod-1.2.1-beta.2.jar", game_versions: ["1.21.4"], loaders: ["fabric"] },
    { id: "b", version_number: "1.2.1", primary_filename: "mod-1.2.1.jar", game_versions: ["1.21.4"], loaders: ["fabric"] },
    { id: "c", version_number: "2.0.0", primary_filename: "mod-2.0.0-forge.jar", game_versions: ["1.21.4"], loaders: ["forge"] }
  ], "1.21.4", "Fabric", "mod");
  assert.equal(best?.id, "b");
});
