'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Loader2,
  Sparkles,
  CheckCircle2,
  Trash2,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Building2,
  PackageCheck,
  Headset,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SettingsPanelHead } from './settings-panel-head';
import { AiKnowledgeCard } from './ai-knowledge';
import {
  AI_PROVIDER_DEFAULT_MODEL,
  AI_PROVIDERS,
  getProviderMeta,
} from '@/lib/ai/defaults';
import type { AiProvider } from '@/lib/ai/types';
import type { AccountMember } from '@/types';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { useTranslations } from 'next-intl';
import {
  buildBusinessBehavior,
  EMPTY_BUSINESS_PROFILE,
  hasBusinessProfile,
  isGeneratedBusinessBehavior,
  normalizeBusinessProfile,
  type BusinessProfile,
  type BusinessProfileField,
} from '@/lib/ai/business-profile';

const MASKED_KEY = '••••••••••••••••';

// Radix Select can't use an empty-string item value, so the "leave
// unassigned" choice gets a sentinel that maps to null in the payload.
const HANDOFF_QUEUE = '__queue__';

export function AiConfig() {
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const t = useTranslations('Settings.aiConfig');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [configured, setConfigured] = useState(false);
  const [managedByPlatform, setManagedByPlatform] = useState(false);
  const [platformKeyAvailable, setPlatformKeyAvailable] = useState(false);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState(AI_PROVIDER_DEFAULT_MODEL.openai);
  const [apiKey, setApiKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [embeddingsKey, setEmbeddingsKey] = useState('');
  const [embeddingsKeyEdited, setEmbeddingsKeyEdited] = useState(false);
  const [hasStoredEmbeddingsKey, setHasStoredEmbeddingsKey] = useState(false);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>({
    ...EMPTY_BUSINESS_PROFILE,
  });
  const [behaviorStep, setBehaviorStep] = useState(0);
  const [isActive, setIsActive] = useState(false);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  // Empty string = leave unassigned (shared queue).
  const [handoffAgentId, setHandoffAgentId] = useState('');
  const [members, setMembers] = useState<AccountMember[]>([]);

  // Guard keyed on the account (not a bare boolean) so an in-place
  // account switch — ownership transfer, multi-account membership —
  // refetches instead of showing the previous account's config. Mirrors
  // the loadedAccountIdRef pattern in whatsapp-config.tsx.
  const loadedAccountIdRef = useRef<string | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE });
    setBehaviorStep(0);
    try {
      const res = await fetch('/api/ai/config', {
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }
      setConfigured(Boolean(data.configured));
      setManagedByPlatform(Boolean(data.managed_by_platform));
      setPlatformKeyAvailable(Boolean(data.platform_key_available));
      const savedProfile = normalizeBusinessProfile(data.business_profile);
      if (savedProfile) {
        if (
          !hasBusinessProfile(savedProfile) &&
          data.system_prompt &&
          !isGeneratedBusinessBehavior(data.system_prompt)
        ) {
          savedProfile.additionalInstructions = data.system_prompt;
        }
        setBusinessProfile(savedProfile);
      } else {
        setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE });
      }
      if (data.configured) {
        setProvider(data.provider);
        setBaseUrl(data.base_url ?? '');
        setModel(data.model);
        setIsActive(data.is_active);
        setAutoReplyEnabled(data.auto_reply_enabled);
        setHandoffAgentId(data.handoff_agent_id ?? '');
      } else {
        setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE });
        setIsActive(false);
        setAutoReplyEnabled(false);
        setHandoffAgentId('');
        setHasStoredKey(Boolean(data.has_key));
        setApiKey(data.has_key ? MASKED_KEY : '');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(Boolean(data.has_embeddings_key));
        setEmbeddingsKey(data.has_embeddings_key ? MASKED_KEY : '');
        setEmbeddingsKeyEdited(false);
      }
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
    void fetchConfig();
    // Members populate the handoff-target picker. Best-effort — on an
    // older deployment without the endpoint the picker just shows the
    // queue option.
    void fetchAccountMembers().then(setMembers);
  }, [accountId, fetchConfig]);

  // Swap the model default when the provider changes, unless the user
  // typed a custom model.
  const handleProviderChange = (next: AiProvider) => {
    setProvider(next);
    const isDefaultModel =
      Object.values(AI_PROVIDER_DEFAULT_MODEL).includes(model) ||
      model.trim() === '';
    if (isDefaultModel) setModel(AI_PROVIDER_DEFAULT_MODEL[next]);
  };

  const keyPayload = () => (keyEdited ? apiKey.trim() : undefined);

  // undefined = leave unchanged; '' typed = null (clear); text = set.
  const embeddingsKeyPayload = () =>
    embeddingsKeyEdited ? embeddingsKey.trim() || null : undefined;

  const behaviorPrompt = buildBusinessBehavior(businessProfile);

  const buildBody = () => ({
    provider,
    base_url: provider === 'custom' ? baseUrl.trim() : undefined,
    model: model.trim(),
    api_key: keyPayload(),
    embeddings_api_key: embeddingsKeyPayload(),
    system_prompt: behaviorPrompt,
    business_profile: businessProfile,
    is_active: isActive,
    auto_reply_enabled: autoReplyEnabled,
    handoff_agent_id: handoffAgentId || null,
  });

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          base_url: provider === 'custom' ? baseUrl.trim() : undefined,
          model: model.trim(),
          api_key: keyPayload(),
        }),
      });
      const data = await res.json();
      if (res.ok) toast.success(t('testSuccess'));
      else toast.error(data.error ?? t('testRejected'));
    } catch {
      toast.error(t('testNetworkError'));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!model.trim()) {
      toast.error(t('missingModel'));
      return;
    }
    if (!managedByPlatform && !configured && !keyEdited) {
      toast.error(t('missingApiKey'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildBody()),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(t('saveSuccess'));
        await fetchConfig();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await fetch('/api/ai/config', { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('removeSuccess'));
        setConfigured(false);
        setHasStoredKey(false);
        setApiKey('');
        setKeyEdited(false);
        setIsActive(false);
        setAutoReplyEnabled(false);
        setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE });
        setBehaviorStep(0);
        setHandoffAgentId('');
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  if (profileLoading || (accountId !== null && loading)) {
    return (
      <div className="text-muted-foreground flex items-center justify-center py-16">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  if (!accountId) {
    return (
      <div className="text-muted-foreground py-4 text-sm">
        {t('accountUnavailable')}
      </div>
    );
  }

  const disabled = !canEdit || saving;
  const profileField = (
    field: BusinessProfileField,
    rows = 3,
    input = false
  ) => {
    const id = `ai-profile-${field}`;
    return (
      <div key={field} className="space-y-2">
        <Label htmlFor={id}>{t(`builder.fields.${field}`)}</Label>
        {input ? (
          <Input
            id={id}
            value={businessProfile[field]}
            onChange={(event) =>
              setBusinessProfile((current) => ({
                ...current,
                [field]: event.target.value,
              }))
            }
            placeholder={t('builder.answerPlaceholder')}
            disabled={disabled}
          />
        ) : (
          <Textarea
            id={id}
            value={businessProfile[field]}
            onChange={(event) =>
              setBusinessProfile((current) => ({
                ...current,
                [field]: event.target.value,
              }))
            }
            placeholder={t('builder.answerPlaceholder')}
            rows={rows}
            disabled={disabled}
          />
        )}
      </div>
    );
  };

  const steps = [
    { title: t('builder.steps.business'), icon: Building2 },
    { title: t('builder.steps.offer'), icon: PackageCheck },
    { title: t('builder.steps.service'), icon: Headset },
    { title: t('builder.steps.review'), icon: ShieldCheck },
  ];

  return (
    <div>
      <SettingsPanelHead title={t('title')} description={t('description')} />

      {!canEdit && (
        <p className="border-border bg-muted/40 text-muted-foreground mb-4 rounded-md border px-3 py-2 text-sm">
          {t('adminOnlyConfig')}
        </p>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="text-primary h-4 w-4" />{' '}
              {t('providerAndKey')}
            </CardTitle>
            <CardDescription>
              {managedByPlatform
                ? t('managedEncryptionNotice')
                : t('encryptionNotice')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {managedByPlatform ? (
              <div className="border-border bg-muted/40 text-muted-foreground rounded-md border px-3 py-2 text-sm">
                <p>{t('managedProviderNotice')}</p>
                {!platformKeyAvailable && (
                  <p className="text-destructive mt-2">
                    {t('managedKeyUnavailable')}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t('provider')}</Label>
                    <Select
                      value={provider}
                      onValueChange={(v) =>
                        handleProviderChange(v as AiProvider)
                      }
                      disabled={disabled}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {AI_PROVIDERS.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="ai-model">{t('model')}</Label>
                    <Input
                      id="ai-model"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder={AI_PROVIDER_DEFAULT_MODEL[provider]}
                      disabled={disabled}
                    />
                  </div>
                </div>

                {provider === 'custom' && (
                  <div className="space-y-2">
                    <Label htmlFor="ai-base-url">Base URL</Label>
                    <Input
                      id="ai-base-url"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://your-host.com/v1"
                      disabled={disabled}
                      autoComplete="off"
                    />
                    <p className="text-muted-foreground text-xs">
                      Any OpenAI-compatible endpoint (must expose
                      /chat/completions over https).
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="ai-key">{t('apiKey')}</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="ai-key"
                        type={showKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(e) => {
                          setApiKey(e.target.value);
                          setKeyEdited(true);
                        }}
                        onFocus={() => {
                          if (!keyEdited && hasStoredKey) {
                            setApiKey('');
                            setKeyEdited(true);
                          }
                        }}
                        placeholder={
                          getProviderMeta(provider)?.keyHint ?? 'API key'
                        }
                        disabled={disabled}
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((s) => !s)}
                        className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
                        tabIndex={-1}
                      >
                        {showKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <Button
                      variant="outline"
                      onClick={handleTest}
                      disabled={disabled || testing}
                    >
                      {testing ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      )}
                      {t('testKey')}
                    </Button>
                  </div>
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="ai-embeddings-key">
                {t('embeddingsKey')}{' '}
                <span className="text-muted-foreground font-normal">
                  {t('optionalSemanticSearch')}
                </span>
              </Label>
              <Input
                id="ai-embeddings-key"
                type="password"
                value={embeddingsKey}
                onChange={(e) => {
                  setEmbeddingsKey(e.target.value);
                  setEmbeddingsKeyEdited(true);
                }}
                onFocus={() => {
                  if (!embeddingsKeyEdited && hasStoredEmbeddingsKey) {
                    setEmbeddingsKey('');
                    setEmbeddingsKeyEdited(true);
                  }
                }}
                placeholder="sk-... (OpenAI)"
                disabled={disabled}
                autoComplete="off"
              />
              <p className="text-muted-foreground text-xs">
                {t('embeddingsHint', {
                  sameKeyText: provider === 'openai' ? t('sameKeyText') : '',
                })}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="text-primary h-4 w-4" />
              {t('behaviour')}
            </CardTitle>
            <CardDescription>{t('builder.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div
              aria-label={t('builder.progressLabel')}
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {steps.map(({ title, icon: Icon }, index) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => setBehaviorStep(index)}
                  aria-current={behaviorStep === index ? 'step' : undefined}
                  className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    behaviorStep === index
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  <Icon className="size-4 shrink-0" />
                  <span>{title}</span>
                </button>
              ))}
            </div>

            <p className="text-muted-foreground text-sm">
              {t('builder.stepCount', {
                current: behaviorStep + 1,
                total: steps.length,
              })}
              {' · '}
              {t('builder.optionalAnswers')}
            </p>

            {behaviorStep === 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {profileField('businessName', 1, true)}
                {profileField('businessType', 1, true)}
                {profileField('website', 1, true)}
                {profileField('targetCustomers')}
                {profileField('languages', 2)}
              </div>
            )}

            {behaviorStep === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {profileField('productsServices')}
                {profileField('keyBenefits')}
                {profileField('pricing')}
                {profileField('orderProcess')}
                {profileField('paymentMethods')}
                {profileField('delivery')}
              </div>
            )}

            {behaviorStep === 2 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {profileField('returns')}
                {profileField('warranty')}
                {profileField('businessHours')}
                {profileField('contactDetails')}
                {profileField('tone', 2)}
                {profileField('replyLength', 2)}
                {profileField('greeting', 2)}
              </div>
            )}

            {behaviorStep === 3 && (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {profileField('avoidPromises')}
                  {profileField('handoffRules')}
                </div>
                {profileField('additionalInstructions')}
                <div className="space-y-2">
                  <Label htmlFor="ai-generated-behavior">
                    {t('builder.preview')}
                  </Label>
                  <Textarea
                    id="ai-generated-behavior"
                    value={behaviorPrompt}
                    readOnly
                    rows={9}
                    className="bg-muted/30 font-mono text-xs"
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('builder.previewHelp')}
                  </p>
                </div>

                <div className="border-border flex items-center justify-between gap-4 rounded-md border p-3">
                  <div>
                    <p className="text-foreground text-sm font-medium">
                      {t('enableAssistant')}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t('enableAssistantDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={isActive}
                    onCheckedChange={setIsActive}
                    disabled={disabled}
                  />
                </div>

                <div className="border-border flex items-center justify-between gap-4 rounded-md border p-3">
                  <div>
                    <p className="text-foreground text-sm font-medium">
                      {t('autoReply')}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t('autoReplyDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={autoReplyEnabled}
                    onCheckedChange={setAutoReplyEnabled}
                    disabled={disabled || !isActive}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ai-handoff">{t('handoffTo')}</Label>
                  <p className="text-muted-foreground text-xs">
                    {t('handoffToDesc')}
                  </p>
                  <Select
                    value={handoffAgentId || HANDOFF_QUEUE}
                    onValueChange={(v) =>
                      setHandoffAgentId(!v || v === HANDOFF_QUEUE ? '' : v)
                    }
                    disabled={disabled || !autoReplyEnabled}
                  >
                    <SelectTrigger id="ai-handoff">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={HANDOFF_QUEUE}>
                        {t('handoffQueue')}
                      </SelectItem>
                      {members.map((m) => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          {memberLabel(m)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            <div className="border-border flex justify-between border-t pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBehaviorStep((step) => Math.max(0, step - 1))}
                disabled={behaviorStep === 0}
              >
                <ChevronLeft className="mr-1 size-4" />
                {t('builder.back')}
              </Button>
              {behaviorStep < steps.length - 1 && (
                <Button
                  type="button"
                  onClick={() =>
                    setBehaviorStep((step) =>
                      Math.min(steps.length - 1, step + 1)
                    )
                  }
                >
                  {t('builder.continue')}
                  <ChevronRight className="ml-1 size-4" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <AiKnowledgeCard
          accountId={accountId}
          canEdit={canEdit}
          hasEmbeddingsKey={
            embeddingsKeyEdited
              ? embeddingsKey.trim().length > 0
              : hasStoredEmbeddingsKey
          }
        />

        <div className="flex items-center justify-between">
          {configured && !managedByPlatform ? (
            <Button
              variant="ghost"
              onClick={handleRemove}
              disabled={!canEdit || removing}
              className="text-destructive hover:text-destructive"
            >
              {removing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {t('remove')}
            </Button>
          ) : (
            <span />
          )}

          <Button onClick={handleSave} disabled={disabled}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
