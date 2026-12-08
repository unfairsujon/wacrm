'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, ShoppingBag } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Product {
  id: string;
  name: string;
  tag_name: string | null;
}
interface Purchase {
  id: string;
  quantity: number;
  purchased_at: string;
  product: { id: string; name: string; tag_name: string | null } | null;
}

/**
 * Mark which products a customer bought. Recording a purchase also tags
 * the customer (tag auto-created per product) so they can be filtered,
 * broadcast to, or used in automations. `onTagged` lets the parent
 * refresh its tag list.
 */
export function ContactPurchases({
  contactId,
  onTagged,
}: {
  contactId: string;
  onTagged?: () => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [selected, setSelected] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, h] = await Promise.all([
      fetch('/api/products').then((r) => r.json()).catch(() => ({})),
      fetch(`/api/contacts/${contactId}/purchases`).then((r) => r.json()).catch(() => ({})),
    ]);
    setProducts(p.products ?? []);
    setPurchases(h.purchases ?? []);
  }, [contactId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function record(productId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}/purchases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: productId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed');
      toast.success('Purchase recorded and customer tagged');
      setSelected('');
      await load();
      onTagged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to record purchase');
    } finally {
      setBusy(false);
    }
  }

  async function createAndRecord() {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to create product');
      setNewName('');
      await record(body.product.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create product');
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 space-y-3 border-t border-border pt-4">
      <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <ShoppingBag className="size-3.5" /> Purchased products
      </p>

      {purchases.length > 0 && (
        <ul className="space-y-1">
          {purchases.map((p) => (
            <li key={p.id} className="flex justify-between text-xs text-muted-foreground">
              <span>
                {p.product?.name ?? 'Deleted product'}
                {p.quantity > 1 ? ` ×${p.quantity}` : ''}
              </span>
              <span>{new Date(p.purchased_at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}

      {products.length > 0 && (
        <div className="flex gap-2">
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="h-8 flex-1 rounded-md border border-border bg-muted px-2 text-xs text-foreground"
          >
            <option value="">Select a product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button size="sm" disabled={!selected || busy} onClick={() => void record(selected)}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Mark bought
          </Button>
        </div>
      )}

      <div className="flex gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New product name"
          className="h-8 text-xs"
        />
        <Button size="sm" variant="outline" disabled={!newName.trim() || busy} onClick={() => void createAndRecord()}>
          Add &amp; tag
        </Button>
      </div>
    </div>
  );
}
