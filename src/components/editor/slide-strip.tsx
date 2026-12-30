"use client";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Post } from "@/lib/optimistic";
import { isVideo } from "@/lib/media";
import { act, useProof } from "@/lib/store";
import { buzz } from "@/lib/ui";
import { Plus } from "../icons";
import { Framed, VideoMark, cx } from "../ui";

export function SlideStrip({ post, selected, onSelect, onAdd }: {
  post: Post; selected: string; onSelect: (id: string) => void; onAdd: () => void;
}) {
  const { photo } = useProof();
  const ids = post.slides.map((s) => s.photoId);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <div>
    <DndContext id={`slides-${post.id}`} sensors={sensors} collisionDetection={closestCenter}
      onDragStart={() => buzz()}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        void act({ type: "orderSlides", postId: post.id, photoIds: arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))) });
      }}>
      <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
        <ul className="hscroll -mx-5 flex gap-2 px-5 py-1" aria-label="Photos in this post, in order">
          {post.slides.map((s, i) => (
            <Thumb key={s.photoId} id={s.photoId} on={selected === s.photoId} label={`${isVideo(photo.get(s.photoId)) ? "Video" : "Photo"} ${i + 1} of ${ids.length}`} onSelect={() => onSelect(s.photoId)}>
              <Framed frame={s} /><VideoMark id={s.photoId} />
            </Thumb>
          ))}
          <li className="shrink-0"><button type="button" onClick={onAdd} aria-label="Add photos" disabled={ids.length >= 20}
            className="grid h-20 w-16 place-items-center rounded-[12px] bg-sunk text-ink2 transition-[scale] active:scale-95 disabled:opacity-40"><Plus /></button></li>
        </ul>
      </SortableContext>
    </DndContext>
    {ids.length > 1 && <p className="quiet num mt-2 text-[14px]">{ids.length >= 20 ? "20 photos, the most Instagram allows." : `${ids.length} of 20 photos.`} Hold and drag to reorder.</p>}
    </div>
  );
}
function Thumb({ id, on, label, onSelect, children }: { id: string; on: boolean; label: string; onSelect: () => void; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx("shrink-0", isDragging && "z-10")}>
      <button type="button" {...attributes} {...listeners} aria-label={label} aria-current={on} onClick={onSelect}
        className={cx("photo relative block h-20 w-16 overflow-hidden rounded-[12px] bg-sunk transition-shadow", on && "ring-2 ring-accent ring-offset-2 ring-offset-paper", isDragging && "shadow-[0_10px_28px_rgb(0_0_0/0.35)]")}>
        {children}
      </button>
    </li>
  );
}
