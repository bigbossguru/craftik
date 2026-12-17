"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check } from "lucide-react";
import type { PDFDocumentProxy } from "@/shared/pdf/pdfjs";
import { cn } from "@/lib/utils";
import type { EditedPage } from "./pageEdits";
import { Thumbnail } from "./Thumbnail";

type Props = {
  pdf: PDFDocumentProxy;
  pages: EditedPage[];
  selected: Set<number>;
  onToggle: (index: number, range: boolean) => void;
  onMove: (from: number, to: number) => void;
};

export function PageGrid({ pdf, pages, selected, onToggle, onMove }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // On phones a long press starts dragging, so a normal swipe still scrolls the page.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = pages.map((p) => p.index);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onMove(ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(144px,1fr))] justify-items-center gap-x-3 gap-y-5">
          {pages.map((page, position) => (
            <SortablePage
              key={page.index}
              pdf={pdf}
              page={page}
              position={position}
              selected={selected.has(page.index)}
              onToggle={onToggle}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

type PageProps = {
  pdf: PDFDocumentProxy;
  page: EditedPage;
  position: number;
  selected: boolean;
  onToggle: (index: number, range: boolean) => void;
};

function SortablePage({ pdf, page, position, selected, onToggle }: PageProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.index,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("touch-manipulation", isDragging && "z-10 opacity-80")}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-pressed={selected}
        aria-label={`Страница ${page.index + 1}${page.rotate ? `, повёрнута на ${page.rotate}°` : ""}`}
        onClick={(e) => onToggle(page.index, e.shiftKey)}
        className={cn(
          "relative flex flex-col items-center gap-2 rounded-lg p-1.5 outline-none select-none",
          "focus-visible:ring-stamp/50 focus-visible:ring-3",
          selected && "ring-stamp bg-stamp/8 ring-2",
        )}
      >
        <Thumbnail pdf={pdf} index={page.index} rotate={page.rotate} />
        <span className={cn("text-sm tabular-nums", selected ? "text-stamp font-medium" : "text-muted-foreground")}>
          {position + 1}
        </span>
        {selected && (
          <span className="bg-stamp absolute top-0 right-0 grid size-6 place-items-center rounded-full text-white">
            <Check className="size-4" aria-hidden />
          </span>
        )}
      </button>
    </li>
  );
}
