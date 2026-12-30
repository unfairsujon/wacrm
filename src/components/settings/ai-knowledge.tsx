'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Loader2,
  Plus,
  Trash2,
  Pencil,
  RefreshCw,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { useTranslations } from 'next-intl';

interface DocSummary {
  id: string;
  title: string;
  updated_at: string;
}

/** Editor target: 'new' when creating, a doc id when editing, null when closed. */
type EditTarget = 'new' | string | null;
type QuickEntryType = 'faq' | 'product' | 'policy' | 'notes';

export function AiKnowledgeCard({
  accountId,
  canEdit,
  hasEmbeddingsKey,
}: {
  accountId: string | null;
  canEdit: boolean;
  hasEmbeddingsKey: boolean;
}) {
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EditTarget>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [entryType, setEntryType] = useState<QuickEntryType>('faq');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [productName, setProductName] = useState('');
  const [productDetails, setProductDetails] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productAvailability, setProductAvailability] = useState('');
  const [policyTitle, setPolicyTitle] = useState('');
  const [policyDetails, setPolicyDetails] = useState('');
  const [notesTitle, setNotesTitle] = useState('');
  const [notesContent, setNotesContent] = useState('');
  const loadedAccountIdRef = useRef<string | null>(null);
  const t = useTranslations('Settings.aiKnowledge');
  const isLoading = loading && accountId !== null;

  const fetchDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/knowledge', {
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json();
      if (res.ok) setDocs(data.documents ?? []);
      else toast.error(data.error ?? t('loadFailed'));
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!accountId) {
      loadedAccountIdRef.current = null;
      return;
    }
    if (loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchDocs();
  }, [accountId, fetchDocs]);

  const openNew = () => {
    setEditing('new');
    setTitle('');
    setContent('');
  };

  const openEdit = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/knowledge/${id}`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('openFailed'));
        return;
      }
      setEditing(id);
      setTitle(data.title ?? '');
      setContent(data.content ?? '');
    } catch {
      toast.error(t('openFailed'));
    }
  };

  const cancelEdit = () => {
    setEditing(null);
    setTitle('');
    setContent('');
  };

  const save = async () => {
    if (!title.trim() || !content.trim()) {
      toast.error(t('titleContentRequired'));
      return;
    }
    setSaving(true);
    try {
      const isNew = editing === 'new';
      const res = await fetch(
        isNew ? '/api/ai/knowledge' : `/api/ai/knowledge/${editing}`,
        {
          method: isNew ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            content: content.trim(),
          }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        const savedId = isNew ? data.id : editing;
        if (typeof savedId !== 'string') {
          toast.error(t('saveFailed'));
          return;
        }
        // A 200 with `warning` means saved but indexing degraded.
        if (data.warning) toast.warning(data.warning);
        else
          toast.success(isNew ? t('saveSuccessNew') : t('saveSuccessUpdate'));
        setDocs((current) => [
          {
            id: savedId,
            title: title.trim(),
            updated_at: new Date().toISOString(),
          },
          ...current.filter((doc) => doc.id !== savedId),
        ]);
        cancelEdit();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const saveQuickEntry = async () => {
    let docTitle = '';
    let docContent = '';
    if (entryType === 'faq') {
      if (!question.trim() || !answer.trim()) {
        toast.error(t('quickEntryRequired'));
        return;
      }
      docTitle = t('faqTitle', { question: question.trim() });
      docContent = `${t('questionLabel')}: ${question.trim()}\n${t('answerLabel')}: ${answer.trim()}`;
    } else if (entryType === 'product') {
      if (!productName.trim() || !productDetails.trim()) {
        toast.error(t('quickEntryRequired'));
        return;
      }
      docTitle = productName.trim();
      docContent = [
        `${t('productDescriptionLabel')}: ${productDetails.trim()}`,
        productPrice.trim()
          ? `${t('productPriceLabel')}: ${productPrice.trim()}`
          : '',
        productAvailability.trim()
          ? `${t('productAvailabilityLabel')}: ${productAvailability.trim()}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
    } else if (entryType === 'policy') {
      if (!policyTitle.trim() || !policyDetails.trim()) {
        toast.error(t('quickEntryRequired'));
        return;
      }
      docTitle = policyTitle.trim();
      docContent = policyDetails.trim();
    } else {
      if (!notesTitle.trim() || !notesContent.trim()) {
        toast.error(t('quickEntryRequired'));
        return;
      }
      docTitle = notesTitle.trim();
      docContent = notesContent.trim();
    }

    setQuickSaving(true);
    try {
      const res = await fetch('/api/ai/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: docTitle, content: docContent }),
      });
      const data = await res.json();
      if (!res.ok || typeof data.id !== 'string') {
        toast.error(data.error ?? t('saveFailed'));
        return;
      }
      if (data.warning) toast.warning(data.warning);
      else toast.success(t('saveSuccessNew'));
      setDocs((current) => [
        { id: data.id, title: docTitle, updated_at: new Date().toISOString() },
        ...current,
      ]);
      setQuestion('');
      setAnswer('');
      setProductName('');
      setProductDetails('');
      setProductPrice('');
      setProductAvailability('');
      setPolicyTitle('');
      setPolicyDetails('');
      setNotesTitle('');
      setNotesContent('');
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setQuickSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/knowledge/${id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('removeSuccess'));
        setDocs((d) => d.filter((x) => x.id !== id));
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    }
  };

  const reindex = async () => {
    setReindexing(true);
    try {
      const res = await fetch('/api/ai/knowledge/reindex', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(t('reindexSuccess', { count: data.reindexed }));
      } else {
        toast.error(data.error ?? t('reindexFailed'));
      }
    } catch {
      toast.error(t('reindexFailed'));
    } finally {
      setReindexing(false);
    }
  };

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="text-primary h-4 w-4" />
              {t('quickEntryTitle')}
            </CardTitle>
            <CardDescription>{t('quickEntryDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="kb-entry-type">{t('entryType')}</Label>
              <Select
                value={entryType}
                onValueChange={(value) => setEntryType(value as QuickEntryType)}
                disabled={quickSaving}
              >
                <SelectTrigger id="kb-entry-type" className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="faq">{t('entryTypes.faq')}</SelectItem>
                  <SelectItem value="product">
                    {t('entryTypes.product')}
                  </SelectItem>
                  <SelectItem value="policy">
                    {t('entryTypes.policy')}
                  </SelectItem>
                  <SelectItem value="notes">{t('entryTypes.notes')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {entryType === 'faq' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kb-faq-question">{t('question')}</Label>
                  <Input
                    id="kb-faq-question"
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder={t('questionPlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kb-faq-answer">{t('answer')}</Label>
                  <Textarea
                    id="kb-faq-answer"
                    value={answer}
                    onChange={(event) => setAnswer(event.target.value)}
                    placeholder={t('answerPlaceholder')}
                    rows={3}
                    disabled={quickSaving}
                  />
                </div>
              </div>
            )}

            {entryType === 'product' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kb-product-name">{t('productName')}</Label>
                  <Input
                    id="kb-product-name"
                    value={productName}
                    onChange={(event) => setProductName(event.target.value)}
                    placeholder={t('productNamePlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kb-product-price">{t('productPrice')}</Label>
                  <Input
                    id="kb-product-price"
                    value={productPrice}
                    onChange={(event) => setProductPrice(event.target.value)}
                    placeholder={t('productPricePlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="kb-product-details">
                    {t('productDetails')}
                  </Label>
                  <Textarea
                    id="kb-product-details"
                    value={productDetails}
                    onChange={(event) => setProductDetails(event.target.value)}
                    placeholder={t('productDetailsPlaceholder')}
                    rows={3}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="kb-product-availability">
                    {t('productAvailability')}
                  </Label>
                  <Input
                    id="kb-product-availability"
                    value={productAvailability}
                    onChange={(event) =>
                      setProductAvailability(event.target.value)
                    }
                    placeholder={t('productAvailabilityPlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
              </div>
            )}

            {entryType === 'policy' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kb-policy-title">{t('policyTitle')}</Label>
                  <Input
                    id="kb-policy-title"
                    value={policyTitle}
                    onChange={(event) => setPolicyTitle(event.target.value)}
                    placeholder={t('policyTitlePlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kb-policy-details">
                    {t('policyDetails')}
                  </Label>
                  <Textarea
                    id="kb-policy-details"
                    value={policyDetails}
                    onChange={(event) => setPolicyDetails(event.target.value)}
                    placeholder={t('policyDetailsPlaceholder')}
                    rows={3}
                    disabled={quickSaving}
                  />
                </div>
              </div>
            )}

            {entryType === 'notes' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kb-notes-title">{t('notesTitle')}</Label>
                  <Input
                    id="kb-notes-title"
                    value={notesTitle}
                    onChange={(event) => setNotesTitle(event.target.value)}
                    placeholder={t('notesTitlePlaceholder')}
                    disabled={quickSaving}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kb-notes-content">{t('notesContent')}</Label>
                  <Textarea
                    id="kb-notes-content"
                    value={notesContent}
                    onChange={(event) => setNotesContent(event.target.value)}
                    placeholder={t('notesContentPlaceholder')}
                    rows={3}
                    disabled={quickSaving}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button
                onClick={() => void saveQuickEntry()}
                disabled={quickSaving}
              >
                {quickSaving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                {t('addToKnowledge')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="text-primary h-4 w-4" /> {t('title')}
          </CardTitle>
          <CardDescription>
            {t('description', {
              searchType: hasEmbeddingsKey
                ? t('semanticSearchOn')
                : t('keywordSearchOn'),
            })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading ? (
            <div className="text-muted-foreground flex items-center py-4 text-sm">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('loading')}
            </div>
          ) : (
            <>
              {docs.length === 0 && editing === null && (
                <p className="text-muted-foreground text-sm">{t('noDocs')}</p>
              )}

              {docs.length > 0 && (
                <ul className="divide-border border-border divide-y rounded-md border">
                  {docs.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <span className="text-foreground min-w-0 truncate text-sm">
                        {doc.title}
                      </span>
                      {canEdit && (
                        <span className="flex shrink-0 gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={() => void openEdit(doc.id)}
                            title="Edit"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive h-8 w-8 p-0"
                            onClick={() => void remove(doc.id)}
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {editing !== null ? (
                <div className="border-border space-y-3 rounded-md border p-3">
                  <div className="space-y-2">
                    <Label htmlFor="kb-title">{t('editDocTitle')}</Label>
                    <Input
                      id="kb-title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={t('editDocTitlePlaceholder')}
                      disabled={saving}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="kb-content">{t('editDocContent')}</Label>
                    <Textarea
                      id="kb-content"
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder={t('editDocContentPlaceholder')}
                      rows={8}
                      disabled={saving}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={cancelEdit}
                      disabled={saving}
                    >
                      {t('cancel')}
                    </Button>
                    <Button onClick={save} disabled={saving}>
                      {saving && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      {t('saveDoc')}
                    </Button>
                  </div>
                </div>
              ) : (
                canEdit && (
                  <div className="flex items-center justify-between">
                    <Button variant="ghost" size="sm" onClick={openNew}>
                      <Plus className="mr-2 h-4 w-4" /> {t('customDocument')}
                    </Button>
                    {hasEmbeddingsKey && docs.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={reindex}
                        disabled={reindexing}
                        title={t('reindexTooltip')}
                      >
                        {reindexing ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-2 h-4 w-4" />
                        )}
                        {t('reindex')}
                      </Button>
                    )}
                  </div>
                )
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
