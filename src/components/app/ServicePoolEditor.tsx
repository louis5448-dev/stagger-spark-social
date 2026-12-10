import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getServicePool, saveServicePool } from "@/lib/pools.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
export function ServicePoolEditor({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<string[] | null>(null);
  const qc = useQueryClient();
  const get = useServerFn(getServicePool),
    save = useServerFn(saveServicePool);
  const query = useQuery({
    queryKey: ["service-pool", id],
    queryFn: () => get({ data: { retailId: id } }),
    enabled: open,
  });
  const members = selected ?? query.data?.members ?? [id];
  const mutation = useMutation({
    mutationFn: () => save({ data: { retailId: id, members } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["service-pool", id] });
      setOpen(false);
      setSelected(null);
      toast.success("Service pool saved");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Manage pool for ${name}`}>
          Backup services
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Primary & backup services</DialogTitle>
          <DialogDescription>
            Primary service plus up to two backups. Every batch starts with the primary. Explicit active-link rejections get two retries before the next compatible backup.
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Backups must share the platform and service type and cover the primary batch limits.
          Assign a platform before configuring a pool.
        </p>
        <div className="grid max-h-80 gap-2 overflow-auto">
          {query.isPending ? (
            <p>Loading compatible services…</p>
          ) : query.isError ? (
            <p className="text-destructive">Unable to load compatible services.</p>
          ) : (
            query.data?.candidates.map((c) => (
              <label
                key={c.id}
                aria-label={`Pool member ${c.name}`}
                className="flex gap-3 rounded-xl border p-3 text-sm"
              >
                <input
                  type="checkbox"
                  checked={members.includes(c.id)}
                  disabled={c.id === id || (!members.includes(c.id) && members.length >= 3)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...members, c.id] : members.filter((m) => m !== c.id),
                    )
                  }
                />
                <span className="min-w-0">
                  <span className="block font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.panels.name} · ID {c.service_id}
                    {c.id === id ? " · Primary" : members.includes(c.id) ? ` · Backup ${members.indexOf(c.id)}` : ""}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
        <Button disabled={mutation.isPending || !query.data} onClick={() => mutation.mutate()}>
          {mutation.isPending ? "Saving…" : "Save service pool"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
