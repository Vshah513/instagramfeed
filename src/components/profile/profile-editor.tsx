"use client";
import { useState } from "react";
import { act, useProof } from "@/lib/store";
import { PhotoPicker } from "../photo-picker";
import { Button, Field, Framed, Sheet, inputClass } from "../ui";

export function ProfileEditor({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} title="Profile">{open && <Body onClose={onClose} />}</Sheet>;
}
const digits = (s: string) => Math.min(1e7, Number(s.replace(/\D/g, "")) || 0);

function Body({ onClose }: { onClose: () => void }) {
  const { state } = useProof();
  const p = state.profile;
  const [d, setD] = useState({
    username: p.username, name: p.name, bio: p.bio, link: p.link, avatarPhotoId: p.avatarPhotoId,
    postCount: p.postCount === null ? "" : String(p.postCount), followers: String(p.followers), following: String(p.following),
  });
  const [picking, setPicking] = useState(false);
  const text = (k: "username" | "name" | "link" | "postCount" | "followers" | "following") => ({
    className: inputClass, value: d[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value }),
  });
  return (
    <form className="space-y-5" onSubmit={(e) => {
      e.preventDefault();
      void act({
        type: "updateProfile", username: d.username.trim().replace(/^@/, ""), name: d.name.trim(), bio: d.bio, link: d.link.trim(),
        avatarPhotoId: d.avatarPhotoId, postCount: d.postCount.trim() ? digits(d.postCount) : null,
        followers: digits(d.followers), following: digits(d.following),
      });
      onClose();
    }}>
      <div className="flex items-center gap-4">
        <span className="relative block size-20 overflow-hidden rounded-full bg-sunk">
          {d.avatarPhotoId && <Framed frame={{ photoId: d.avatarPhotoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} eager />}
        </span>
        <Button onClick={() => setPicking(true)}>{d.avatarPhotoId ? "Change photo" : "Add a photo"}</Button>
      </div>
      <Field label="Username"><input {...text("username")} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} /></Field>
      <Field label="Name"><input {...text("name")} maxLength={64} /></Field>
      <Field label="Bio" hint={`${d.bio.length}/150`}><textarea className={inputClass + " min-h-24 resize-none"} maxLength={150} value={d.bio} onChange={(e) => setD({ ...d, bio: e.target.value })} /></Field>
      <Field label="Link"><input {...text("link")} maxLength={200} inputMode="url" autoCapitalize="none" /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Posts"><input {...text("postCount")} inputMode="numeric" placeholder="Auto" /></Field>
        <Field label="Followers"><input {...text("followers")} inputMode="numeric" /></Field>
        <Field label="Following"><input {...text("following")} inputMode="numeric" /></Field>
      </div>
      <Button tone="solid" type="submit" className="w-full">Save</Button>
      <PhotoPicker open={picking} onClose={() => setPicking(false)} title="Profile photo" max={1} confirm={() => "Use this photo"} onPick={([avatarPhotoId]) => setD({ ...d, avatarPhotoId })} />
    </form>
  );
}
