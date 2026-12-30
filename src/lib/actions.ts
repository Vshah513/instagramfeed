import { z } from "zod";

/**
 * Every change anyone can make is one of these. A friend's suggestion is simply a
 * stored action: accepting it runs the exact code path the owner's own edit would.
 */

const id = z.string().regex(/^[\w-]{6,64}$/);
const unit = z.number().min(0).max(1);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);

export const RATIOS = ["3:4", "4:5", "1:1"] as const;
export const KINDS = ["post", "story"] as const;
export const STATUSES = ["idea", "draft", "ready", "posted"] as const;
export const REACTIONS = ["love", "fire", "unsure"] as const;
export const SYMBOLS = [
  "sun", "moon", "plane", "heart", "camera", "music", "coffee", "leaf", "wave", "star", "home", "spark",
] as const;
/** Posts choose from RATIOS. A story is always the shape of the screen. */
export type Ratio = (typeof RATIOS)[number] | "9:16";
export type Kind = (typeof KINDS)[number];
export type Status = (typeof STATUSES)[number];
export type ReactionKind = (typeof REACTIONS)[number];
export type SymbolName = (typeof SYMBOLS)[number];

/** Measured once in the browser when a photo is imported. */
export const photoStats = z.object({
  palette: z.array(z.object({ hex, weight: unit })).max(6),
  /** Mean colour in OKLab */
  lab: z.tuple([z.number(), z.number(), z.number()]),
  contrast: z.number(),
  chroma: z.number(),
  sharpness: z.number(),
  /** 64-bit difference hash, hex */
  hash: z.string().regex(/^[0-9a-f]{16}$/),
  /** Where the visual interest sits, 0..1 */
  interest: z.tuple([unit, unit]),
});
export type PhotoStats = z.infer<typeof photoStats>;

const apple = (host: string) => z.string().max(600).regex(new RegExp(`^https://([\\w-]+\\.)*${host}/`));
/** A song as Apple's search describes it. Only links are kept, never the audio. */
export const song = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1).max(200), artist: z.string().max(200),
  art: apple("mzstatic\\.com"), preview: apple("itunes\\.apple\\.com"), link: apple("(music|itunes)\\.apple\\.com"),
  /** Which part to pick on Instagram, in your own words. */
  part: z.string().max(60),
});
export type Song = z.infer<typeof song>;

const newPhoto = z.object({
  id,
  width: z.number().int().positive().max(10000),
  height: z.number().int().positive().max(10000),
  stats: photoStats.nullable(),
  /** How long it plays, for a video. */
  seconds: z.number().positive().max(3600).nullish(),
});
export type NewPhoto = z.infer<typeof newPhoto>;

const photoIds = z.array(id).min(1).max(20);

const suggestibleShapes = [
  z.object({ type: z.literal("createPost"), id, photoIds, caption: z.string().max(2200).default(""), kind: z.enum(KINDS).optional() }),
  z.object({ type: z.literal("addPhotos"), postId: id, photoIds, role: z.enum(["slide", "alternate"]) }),
  z.object({ type: z.literal("setCover"), postId: id, photoId: id }),
  z.object({ type: z.literal("orderSlides"), postId: id, photoIds }),
  z.object({ type: z.literal("setCaption"), postId: id, caption: z.string().max(2200) }),
  z.object({ type: z.literal("setSong"), postId: id, song: song.nullable() }),
  z.object({ type: z.literal("movePost"), postId: id, index: z.number().int().min(0).max(500) }),
] as const;

export const suggestible = z.discriminatedUnion("type", suggestibleShapes);
export type Suggestible = z.infer<typeof suggestible>;

export const action = z.discriminatedUnion("type", [
  ...suggestibleShapes,
  /** Photos whose files have finished uploading, in the order they were chosen. */
  z.object({ type: z.literal("registerPhotos"), photos: z.array(newPhoto).min(1).max(40) }),
  /** One at a time, as sent by copies of the app opened before registerPhotos existed. */
  newPhoto.extend({ type: z.literal("registerPhoto") }),
  z.object({ type: z.literal("setPhotoStats"), photoId: id, stats: photoStats }),
  z.object({ type: z.literal("deletePhotos"), photoIds: z.array(id).min(1).max(200) }),
  z.object({
    type: z.literal("updatePost"), postId: id,
    status: z.enum(STATUSES).optional(),
    ratio: z.enum(RATIOS).optional(),
    notes: z.string().max(5000).optional(),
    pinned: z.boolean().optional(),
    hidden: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("framePhoto"), postId: id, photoId: id,
    focusX: unit, focusY: unit, zoom: z.number().min(1).max(4),
    /** Stories only: show the whole photo instead of filling the screen. */
    fit: z.boolean().optional(),
  }),
  z.object({ type: z.literal("removeFromPost"), postId: id, photoId: id }),
  z.object({ type: z.literal("deletePost"), postId: id }),
  /** Posts that are already on Instagram, newest first. They go above `before`, or at the end. */
  z.object({
    type: z.literal("addPastPosts"), posts: z.array(z.object({ id, photoId: id })).min(1).max(300),
    ratio: z.enum(RATIOS), before: id.nullable(),
  }),
  /** This planned post is that live one. */
  z.object({ type: z.literal("linkPost"), postId: id, instagramPostId: id }),
  z.object({
    type: z.literal("updateProfile"),
    username: z.string().max(30).optional(),
    name: z.string().max(64).optional(),
    bio: z.string().max(300).optional(),
    link: z.string().max(200).optional(),
    avatarPhotoId: id.nullable().optional(),
    postCount: z.number().int().min(0).max(1e7).nullable().optional(),
    followers: z.number().int().min(0).max(1e10).optional(),
    following: z.number().int().min(0).max(1e7).optional(),
    snippets: z.array(z.string().max(1000)).max(40).optional(),
  }),
  z.object({
    type: z.literal("saveHighlight"), id,
    title: z.string().max(16),
    kind: z.enum(["photo", "symbol", "color"]),
    photoId: id.nullable(),
    symbol: z.enum(SYMBOLS).nullable(),
    color: hex,
  }),
  z.object({ type: z.literal("orderHighlights"), ids: z.array(id).max(100) }),
  z.object({ type: z.literal("deleteHighlight"), id }),
  z.object({ type: z.literal("invite"), name: z.string().trim().min(1).max(40) }),
  z.object({ type: z.literal("renewInvite"), personId: id }),
  z.object({ type: z.literal("revoke"), personId: id }),
  z.object({ type: z.literal("suggest"), action: suggestible, note: z.string().max(500).default("") }),
  z.object({ type: z.literal("withdraw"), suggestionId: id }),
  z.object({ type: z.literal("decide"), suggestionId: id, accept: z.boolean() }),
  z.object({ type: z.literal("comment"), id, postId: id, body: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal("deleteComment"), id }),
  z.object({ type: z.literal("react"), postId: id, kind: z.enum(REACTIONS).nullable() }),
]);
export type Action = z.infer<typeof action>;
export type ActionType = Action["type"];

/** The only actions a friend may call directly. Everything else is owner-only. */
export const GUEST_ACTIONS: ReadonlySet<ActionType> = new Set([
  "registerPhoto", "registerPhotos", "suggest", "withdraw", "comment", "deleteComment", "react",
]);

export const SUGGESTIBLE: ReadonlySet<string> = new Set(
  suggestibleShapes.map((s) => s.shape.type.value),
);
export const isSuggestible = (a: Action): a is Suggestible => SUGGESTIBLE.has(a.type);
