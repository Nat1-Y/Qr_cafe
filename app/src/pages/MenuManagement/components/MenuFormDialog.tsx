import { t } from "@/i18n";
import React from 'react';
import { Check, Plus, X } from '@/components/icons';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { MenuItem, MenuFormData } from '../types';
import { FASTING_SUB } from '../constants';
import { categoryTone } from './menu-look';

interface MenuFormDialogProps {
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  selectedItem: MenuItem | null;
  formData: MenuFormData;
  setFormData: React.Dispatch<React.SetStateAction<MenuFormData>>;
  handleSubmit: (e: React.FormEvent) => void;
  /** Fasting items also need a kind (Break fast, Lunch, Extra). */
  shouldShowSubCat: boolean;
  availableCategories: string[];
  mainCategories: Array<{ name: string; slug: string }>;
  onAddMainCategory: (name: string) => Promise<{ name: string; slug: string } | null>;
  /** Adds a category to the Categories list and picks it. */
  onAddCategory: (name: string) => Promise<void>;
}

const sectionLabel = (entry: { name: string; slug: string }) =>
  String(entry?.name || entry?.slug || '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

/** A big, tappable choice. */
function Choice({
  chosen,
  onClick,
  dot,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  dot?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chosen}
      className={cn(
        'inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors',
        'focus-visible:ring-4 focus-visible:ring-ring',
        chosen ? 'bg-primary text-primary-foreground shadow-glow' : 'bg-muted/70 text-foreground hover:bg-primary/[0.08]',
      )}
    >
      {chosen ? <Check className="size-4" /> : dot && <span className={cn('size-2.5 rounded-full', dot)} />}
      {children}
    </button>
  );
}

/** A "+ New …" button that turns into a small box to type the name. */
function AddNew({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (name: string) => Promise<void> | void;
}) {
  const [value, setValue] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const add = async () => {
    const name = (value ?? '').trim();
    if (!name) return;
    setBusy(true);
    try {
      await onAdd(name);
      setValue(null);
    } finally {
      setBusy(false);
    }
  };

  if (value === null) {
    return (
      <button
        type="button"
        onClick={() => setValue('')}
        className="inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-primary outline-none hover:bg-primary/[0.07] focus-visible:ring-4 focus-visible:ring-ring"
      >
        <Plus className="size-4" />
        {label}
      </button>
    );
  }
  return (
    <div className="flex w-full gap-2 sm:w-auto">
      <Input
        autoFocus
        className="h-11 sm:w-52"
        placeholder={placeholder}
        value={value}
        maxLength={100}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            setValue(null);
          }
        }}
      />
      <Button type="button" className="h-11" onClick={add} disabled={busy}>
        {busy ? 'Adding…' : 'Add'}
      </Button>
    </div>
  );
}

/**
 * Add or change one menu item: name, price, category, the section that makes
 * it, quick notes. The same layout as the web owner Menu.
 */
export const MenuFormDialog: React.FC<MenuFormDialogProps> = ({
  dialogOpen,
  setDialogOpen,
  selectedItem,
  formData,
  setFormData,
  handleSubmit,
  shouldShowSubCat,
  availableCategories,
  mainCategories,
  onAddMainCategory,
  onAddCategory,
}) => {
  const [newNote, setNewNote] = React.useState('');
  const notes = formData.predefined_notes ?? [];
  const set = (patch: Partial<MenuFormData>) => setFormData((p) => ({ ...p, ...patch }));

  const addNote = () => {
    const value = newNote.trim().slice(0, 100);
    if (!value) return;
    if (!notes.some((n) => n.toLowerCase() === value.toLowerCase())) {
      set({ predefined_notes: [...notes, value] });
    }
    setNewNote('');
  };

  // Only the categories from the Categories list.
  const categoryNames = availableCategories;

  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{selectedItem ? 'Change item' : 'Add an item'}</DialogTitle>
          <DialogDescription>
            {selectedItem ? 'Change what you need, then tap Save.' : 'Write the name and price, then pick a category.'}
          </DialogDescription>
        </DialogHeader>

        <form id="menu-item-form" onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
            <div className="space-y-2">
              <Label htmlFor="item-name">Name</Label>
              <Input
                id="item-name"
                autoFocus={!selectedItem}
                className="h-12 text-[17px]"
                placeholder="Example: Macchiato"
                value={formData.name}
                maxLength={200}
                onChange={(e) => set({ name: e.target.value })}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="item-price">Price (birr)</Label>
              <Input
                id="item-price"
                className="h-12 text-[17px] tabular-nums"
                inputMode="numeric"
                placeholder="0"
                value={formData.price}
                onChange={(e) => set({ price: e.target.value.replace(/[^\d]/g, '') })}
                required
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <Label>Category</Label>
            <div className="flex flex-wrap gap-2">
              {categoryNames.map((name) => (
                <Choice
                  key={name}
                  chosen={formData.category === name}
                  dot={categoryTone(name).dot}
                  onClick={() => set({ category: formData.category === name ? '' : name })}
                >
                  {name}
                </Choice>
              ))}
              <AddNew label="New category" placeholder="Example: Juice" onAdd={onAddCategory} />
            </div>
          </div>

          {shouldShowSubCat && (
            <div className="space-y-2.5">
              <Label>Kind</Label>
              <div className="flex flex-wrap gap-2">
                {FASTING_SUB.map((kind) => (
                  <Choice key={kind} chosen={formData.sub_category === kind} onClick={() => set({ sub_category: kind })}>
                    {kind}
                  </Choice>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <Label>Made at (where the order prints)</Label>
            <div className="flex flex-wrap gap-2">
              {mainCategories.map((s) => (
                <Choice key={s.slug} chosen={formData.main_category === s.slug} onClick={() => set({ main_category: s.slug })}>
                  {sectionLabel(s)}
                </Choice>
              ))}
              <AddNew
                label="New section"
                placeholder="Example: Kitchen"
                onAdd={async (name) => {
                  await onAddMainCategory(name);
                }}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <Label htmlFor="item-note">Quick notes (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="item-note"
                className="h-11"
                value={newNote}
                maxLength={100}
                placeholder="Example: No sugar"
                onChange={(e) => setNewNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addNote();
                  }
                }}
              />
              <Button type="button" variant="outline" className="h-11" onClick={addNote}>
                Add
              </Button>
            </div>
            {notes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {notes.map((note) => (
                  <span key={note} className="inline-flex h-9 items-center gap-1 rounded-full bg-muted/70 pl-3.5 pr-1.5 text-sm font-medium">
                    {note}
                    <button
                      type="button"
                      onClick={() => set({ predefined_notes: notes.filter((n) => n !== note) })}
                      className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={t("Remove {note}", { note })}
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Waiters can tap these when they order this item.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-tags">Tags (optional)</Label>
            <Input
              id="item-tags"
              className="h-11"
              value={formData.tags}
              onChange={(e) => set({ tags: e.target.value })}
              placeholder="Example: Cold drinks, popular, new"
            />
            <p className="text-xs text-muted-foreground">Put a comma between tags.</p>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-2xl bg-muted/45 px-4 py-3">
            <span>
              <span className="block font-semibold text-foreground">Can be ordered</span>
              <span className="text-xs text-muted-foreground">Turn off when it is sold out.</span>
            </span>
            <Switch checked={formData.is_available} onCheckedChange={(v) => set({ is_available: v })} />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="lg">
              {selectedItem ? 'Save' : 'Add item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default MenuFormDialog;
