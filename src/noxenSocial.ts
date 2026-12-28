import { invoke } from "@tauri-apps/api/core";
export type ShareVisibility = "private" | "friends" | "public";
export type UserRelation = "self" | "blocked_by_me" | "friend" | "pending_out" | "pending_in" | "none";
export interface SocialUserCard { id: string; username: string; display_name: string; avatar_url: string | null; mc_username?: string | null; relation?: UserRelation | null; is_friend?: boolean | null; is_self?: boolean | null; }
export interface FriendItem { friendship_id: string; user_id: string; username: string; display_name: string; avatar_url: string | null; mc_username?: string | null; shared_count: number; }
export interface FriendRequestItem { friendship_id: string; direction: "incoming" | "outgoing"; user_id: string; username: string; display_name: string; avatar_url: string | null; mc_username?: string | null; created_at: string; }
export interface BlockItem { user_id: string; username: string; display_name: string; avatar_url: string | null; created_at: string; }
export interface SocialOverview { friends: FriendItem[]; requests: FriendRequestItem[]; blocks: BlockItem[]; }
export interface SharedInstanceSummary { id: string; owner_id: string; name: string; mc_version: string; loader: string; icon_preset: string | null; icon_data_url: string | null; visibility: ShareVisibility; follows_global: boolean; share_code: string; mods_count: number; created_at: string; updated_at: string; owner?: SocialUserCard | null; }
export interface GlobalVisibilityResult { default_visibility: ShareVisibility; updated_count: number; }
export interface SyncInstanceInput { instance_id: string; existing_shared_id?: string | null; custom_icon_data_url?: string | null; content_metadata?: unknown; }
export interface SyncAllResult { default_visibility: ShareVisibility; synced: number; created: number; updated: number; errors: string[]; mapping: Record<string, string>; }
export interface LocalModCandidate { file_name: string; path: string; sha1: string; size: number; enabled: boolean; too_large: boolean; supported: boolean; reason?: string | null; }
export interface PublishPreviewResult { linked_mods: number; linked_other: number; local_mods: LocalModCandidate[]; oversized_mods: LocalModCandidate[]; skipped_other_local: LocalModCandidate[]; }
export interface PublishResult { item: SharedInstanceSummary; linked_mods: number; local_uploaded: number; local_reused: number; unlinked_count: number; oversized_files: string[]; icon_dropped: boolean; size_bytes: number; }
export interface FriendProfilePayload { profile: SocialUserCard; instances: SharedInstanceSummary[]; }
export interface ImportedSharedResult { instance: { id: string; name: string; version: string; loader: string; icon_preset?: string; folder_name?: string }; installed_files: string[]; content_metadata: unknown[] | null; modpack_meta: Record<string, unknown> | null; custom_icon_data_url: string | null; message: string; failed_files: { name: string; path: string; reason: string }[]; manual_downloads: { name: string; file_name: string; url: string }[]; }
export const socialSearchUser = (username: string) => invoke<SocialUserCard | null>("social_search_user", { username });
export const socialGetOverview = () => invoke<SocialOverview>("social_get_overview");
export const socialSendFriendRequest = (targetUserId: string) => invoke<void>("social_send_friend_request", { targetUserId });
export const socialAcceptFriendRequest = (friendshipId: string) => invoke<void>("social_accept_friend_request", { friendshipId });
export const socialDeleteFriendship = (friendshipId: string) => invoke<void>("social_delete_friendship", { friendshipId });
export const socialBlockUser = (targetUserId: string) => invoke<void>("social_block_user", { targetUserId });
export const socialUnblockUser = (targetUserId: string) => invoke<void>("social_unblock_user", { targetUserId });
export const socialListMyShared = () => invoke<SharedInstanceSummary[]>("social_list_my_shared");
export const socialPreviewPublish = (args: { instanceId: string; contentMetadata?: unknown; modpackMeta?: unknown; apiKey?: string | null }) => invoke<PublishPreviewResult>("social_preview_publish", args);
export const socialPublishInstance = (args: { instanceId: string; visibility: ShareVisibility; customIconDataUrl?: string | null; contentMetadata?: unknown; modpackMeta?: unknown; apiKey?: string | null; existingSharedId?: string | null; followsGlobal?: boolean }) => invoke<PublishResult>("social_publish_instance", args);
export const socialUpdateSharedVisibility = (sharedId: string, visibility: ShareVisibility, followsGlobal?: boolean) => invoke<SharedInstanceSummary>("social_update_shared_visibility", { sharedId, visibility, followsGlobal: followsGlobal ?? false });
export const socialGetShareSettings = () => invoke<ShareVisibility>("social_get_share_settings");
export const socialSetGlobalVisibility = (visibility: ShareVisibility) => invoke<GlobalVisibilityResult>("social_set_global_visibility", { visibility });
export const socialSyncAllInstances = (items: SyncInstanceInput[], apiKey?: string | null) => invoke<SyncAllResult>("social_sync_all_instances", { items, apiKey: apiKey ?? null });
export interface FriendMessage { id: string; sender_id: string; recipient_id: string; body: string; read_at: string | null; created_at: string; msg_type: "text" | "instance" | "screenshot"; shared_instance_id?: string | null; attachment_path?: string | null; attachment_name?: string | null; shared_instance?: SharedInstanceSummary | null; }
export interface AllScreenshotItem { instance_id: string; instance_name: string; name: string; path: string; modified_secs: number; }
export const listAllScreenshots = () => invoke<AllScreenshotItem[]>("list_all_screenshots");
export const readScreenshotDataUrl = (path: string) => invoke<string>("read_screenshot_data_url", { path });
export const socialSendInstanceMessage = (recipientId: string, sharedInstanceId: string, caption?: string | null) => invoke<FriendMessage>("social_send_instance_message", { recipientId, sharedInstanceId, caption: caption ?? null });
export const socialSendScreenshotMessage = (recipientId: string, imageDataUrl: string, attachmentName?: string | null, caption?: string | null) => invoke<FriendMessage>("social_send_screenshot_message", { recipientId, imageDataUrl, attachmentName: attachmentName ?? null, caption: caption ?? null });
export const socialSignChatImage = (attachmentPath: string) => invoke<string>("social_sign_chat_image", { attachmentPath });
export interface ManifestFileEntry { path: string; type?: string; source: "modrinth" | "curseforge" | "local"; projectId: string; fileId: string; sha1?: string; size?: number; enabled?: boolean; }
export interface SharedInstanceDetails { item: SharedInstanceSummary; loader_version: string | null; size_bytes: number; files: ManifestFileEntry[]; }
export const socialGetSharedInstanceDetails = (sharedId: string) => invoke<SharedInstanceDetails>("social_get_shared_instance_details", { sharedId });
export interface ModrinthMetaLite { id: string; title: string; icon_url: string | null; description: string; slug: string; }
const mrCache = new Map<string, ModrinthMetaLite>();
const detailsCache = new Map<string, SharedInstanceDetails>();
export async function getSharedDetailsCached(sharedId: string): Promise<SharedInstanceDetails> {
  const hit = detailsCache.get(sharedId); if (hit) return hit;
  const d = await socialGetSharedInstanceDetails(sharedId);
  detailsCache.set(sharedId, d); return d;
}
export async function fetchModrinthProjectsLite(ids: string[]): Promise<Record<string, ModrinthMetaLite>> {
  const unique = Array.from(new Set(ids.filter(id => /^[a-zA-Z0-9_-]{1,64}$/.test(id))));
  const missing = unique.filter(id => !mrCache.has(id));
  for (let i = 0; i < missing.length; i += 60) {
    const chunk = missing.slice(i, i + 60);
    try {
      const resp = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
      if (resp.ok) {
        const arr = (await resp.json()) as Record<string, unknown>[];
        for (const p of arr) {
          const id = String(p.id ?? ""); if (!id) continue;
          const ico = typeof p.icon_url === "string" && p.icon_url.startsWith("https://") ? p.icon_url : null;
          mrCache.set(id, { id, title: String(p.title ?? id), icon_url: ico, description: String(p.description ?? ""), slug: String(p.slug ?? "") });
        }
      }
    } catch { /* ignore offline */ }
  }
  const out: Record<string, ModrinthMetaLite> = {};
  for (const id of unique) { const v = mrCache.get(id); if (v) out[id] = v; }
  return out;
}
export interface UnreadCountItem { sender_id: string; unread_count: number; }
export const socialGetUnreadCounts = () => invoke<UnreadCountItem[]>("social_get_unread_counts");
export const socialListMessages = (friendId: string) => invoke<FriendMessage[]>("social_list_messages", { friendId });
export const socialSendMessage = (recipientId: string, body: string) => invoke<FriendMessage>("social_send_message", { recipientId, body });
export const socialMarkMessagesRead = (friendId: string) => invoke<void>("social_mark_messages_read", { friendId });
export const socialDeleteMessage = (messageId: string) => invoke<void>("social_delete_message", { messageId });
export const socialDeleteSharedInstance = (sharedId: string) => invoke<void>("social_delete_shared_instance", { sharedId });
export const socialGetFriendProfile = (userId: string) => invoke<FriendProfilePayload>("social_get_friend_profile", { userId });
export const socialLookupByCode = (code: string) => invoke<SharedInstanceSummary | null>("social_lookup_by_code", { code });
export const socialInstallSharedInstance = (sharedId: string, customName?: string | null, apiKey?: string | null) => invoke<ImportedSharedResult>("social_install_shared_instance", { sharedId, customName: customName ?? null, apiKey: apiKey ?? null });
