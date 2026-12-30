import {
  bigint, boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp,
} from "drizzle-orm/pg-core";
import type { PhotoStats, Song, Suggestible } from "@/lib/actions";

const now = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** Single row, id = 1. */
export const profile = pgTable("profile", {
  id: integer().primaryKey(),
  username: text().notNull().default("yourname"),
  name: text().notNull().default(""),
  bio: text().notNull().default(""),
  link: text().notNull().default(""),
  avatarPhotoId: text("avatar_photo_id"),
  postCount: integer("post_count"),
  followers: integer().notNull().default(0),
  following: integer().notNull().default(0),
  snippets: jsonb().$type<string[]>().notNull().default([]),
});

export const photos = pgTable("photos", {
  id: text().primaryKey(),
  /** "owner", "instagram", or a person id */
  addedBy: text("added_by").notNull(),
  /** A friend's photo stays out of the tray until the suggestion carrying it is accepted. */
  approved: boolean().notNull().default(true),
  width: integer().notNull(),
  height: integer().notNull(),
  bytes: integer().notNull(),
  /** How long it plays. Only videos have this. */
  seconds: doublePrecision(),
  stats: jsonb().$type<PhotoStats>(),
  createdAt: now(),
});

export const posts = pgTable("posts", {
  id: text().primaryKey(),
  source: text({ enum: ["planned", "instagram"] }).notNull().default("planned"),
  kind: text({ enum: ["post", "story"] }).notNull().default("post"),
  igId: text("ig_id").unique(),
  permalink: text(),
  /** How many photos the live post has. Only its cover is copied here. */
  igSlides: integer("ig_slides"),
  /** Ideas live only in the workshop. Trying one on makes it a draft, which puts it in the grid. */
  status: text({ enum: ["idea", "draft", "ready", "posted"] }).notNull().default("idea"),
  caption: text().notNull().default(""),
  notes: text().notNull().default(""),
  song: jsonb().$type<Song>(),
  ratio: text({ enum: ["3:4", "4:5", "1:1", "9:16"] }).notNull().default("4:5"),
  /** Order among planned posts; lowest sits first in the grid. */
  rank: doublePrecision().notNull().default(0),
  takenAt: timestamp("taken_at", { withTimezone: true }),
  pinned: boolean().notNull().default(false),
  hidden: boolean().notNull().default(false),
  /** People whose accepted suggestions shaped this post. */
  credits: jsonb().$type<string[]>().notNull().default([]),
  createdAt: now(),
});

export const postPhotos = pgTable("post_photos", {
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  photoId: text("photo_id").notNull().references(() => photos.id, { onDelete: "cascade" }),
  role: text({ enum: ["slide", "alternate"] }).notNull().default("slide"),
  rank: integer().notNull().default(0),
  focusX: doublePrecision("focus_x").notNull().default(0.5),
  focusY: doublePrecision("focus_y").notNull().default(0.5),
  zoom: doublePrecision().notNull().default(1),
  fit: boolean().notNull().default(false),
}, (t) => [primaryKey({ columns: [t.postId, t.photoId] })]);

export const highlights = pgTable("highlights", {
  id: text().primaryKey(),
  title: text().notNull(),
  kind: text({ enum: ["photo", "symbol", "color"] }).notNull(),
  photoId: text("photo_id").references(() => photos.id, { onDelete: "set null" }),
  symbol: text(),
  color: text().notNull().default("#d9d5cf"),
  rank: integer().notNull().default(0),
});

export const people = pgTable("people", {
  id: text().primaryKey(),
  name: text().notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: now(),
});

export const suggestions = pgTable("suggestions", {
  id: text().primaryKey(),
  personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
  postId: text("post_id").references(() => posts.id, { onDelete: "cascade" }),
  action: jsonb().$type<Suggestible>().notNull(),
  note: text().notNull().default(""),
  status: text({ enum: ["open", "accepted", "passed"] }).notNull().default("open"),
  createdAt: now(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (t) => [index("suggestions_status").on(t.status)]);

export const comments = pgTable("comments", {
  id: text().primaryKey(),
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  /** "owner" or a person id */
  author: text().notNull(),
  body: text().notNull(),
  createdAt: now(),
});

export const reactions = pgTable("reactions", {
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  author: text().notNull(),
  kind: text({ enum: ["love", "fire", "unsure"] }).notNull(),
}, (t) => [primaryKey({ columns: [t.postId, t.author] })]);

/** Single row, id = 1. */
export const igConnection = pgTable("ig_connection", {
  id: integer().primaryKey(),
  tokenSealed: text("token_sealed").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
});

export const attempts = pgTable("attempts", {
  key: text().primaryKey(),
  count: integer().notNull(),
  windowStart: bigint("window_start", { mode: "number" }).notNull(),
});
