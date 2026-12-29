'use client';

import React, { useState } from 'react';
import { Building2, ClipboardList, FileStack, ScrollText, Server, Settings2, SlidersHorizontal, Users } from 'lucide-react';
import type { SessionContext } from '@/lib/types';
import { AuditPanel } from './admin/AuditPanel';
import { SystemHealthPanel } from './admin/SystemHealthPanel';
import { BrandingPanel } from './admin/BrandingPanel';
import { PrivacyRegisterPanel, SettingsPanel } from './admin/GovernancePanel';
import { PrivacyControlsPanel } from './admin/PrivacyControlsPanel';
import { TemplatesPanel } from './admin/TemplatesPanel';
import { UsersPanel } from './admin/UsersPanel';
import type {
  AdminSettingsBundle,
  AuditIntegrity,
  AuditRow,
  CompanyProfileRow,
  DsrRow,
  TemplateRow,
} from './admin/types';
import { TabPanel, Tabs, type TabItem } from './ui/Tabs';
import { useToast } from './ui/Toast';
import { readJson } from './ui/cx';
import { useI18n } from '@/lib/i18n';

export type {
  AdminSettingsBundle,
  ApprovalPolicyRow,
  AuditRow,
  CompanyProfileRow,
  DsrRow,
  ProviderConfigRow,
  RetentionPolicyRow,
  TemplateRow,
} from './admin/types';
import { PageHeader } from './ui/PageHeader';

type AdminTab = 'branding' | 'templates' | 'users' | 'settings' | 'privacy' | 'health' | 'audit';

const ID_BASE = 'admin';

export function AdminClient({
  session,
  initialAudit,
  initialIntegrity,
  initialSettings,
  initialDsr,
  initialProfiles,
  initialTemplates,
}: {
  session: SessionContext;
  initialAudit: AuditRow[];
  initialIntegrity: AuditIntegrity;
  initialSettings: AdminSettingsBundle;
  initialDsr: DsrRow[];
  initialProfiles: CompanyProfileRow[];
  initialTemplates: TemplateRow[];
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const isAdmin = session.role === 'admin';
  const [tab, setTab] = useState<AdminTab>(isAdmin ? 'branding' : 'audit');
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>(initialAudit);
  const [integrity, setIntegrity] = useState<AuditIntegrity>(initialIntegrity);
  const [settings, setSettings] = useState<AdminSettingsBundle>(initialSettings);
  const [dsrList, setDsrList] = useState<DsrRow[]>(initialDsr);
  const [profiles, setProfiles] = useState<CompanyProfileRow[]>(initialProfiles);
  const [templates, setTemplates] = useState<TemplateRow[]>(initialTemplates);

  const refreshFailed = () => toast.error(tr('The latest data could not be loaded. Reload the page to see the current state.'));

  async function refreshAudit() {
    try {
      const res = await fetch('/api/audit');
      if (!res.ok) return refreshFailed();
      const d = await readJson(res);
      setAuditEvents((d.events as AuditRow[] | undefined) ?? []);
      if (d.integrity) setIntegrity(d.integrity as AuditIntegrity);
    } catch {
      refreshFailed();
    }
  }

  async function refreshProfiles() {
    try {
      const res = await fetch('/api/admin/company-profiles');
      if (!res.ok) return refreshFailed();
      const d = await readJson(res);
      setProfiles((d.profiles as CompanyProfileRow[] | undefined) ?? []);
    } catch {
      refreshFailed();
    }
  }

  async function refreshTemplates() {
    try {
      const res = await fetch('/api/admin/templates');
      if (!res.ok) return refreshFailed();
      const d = await readJson(res);
      setTemplates((d.templates as TemplateRow[] | undefined) ?? []);
    } catch {
      refreshFailed();
    }
  }

  const tabs: Array<TabItem<AdminTab>> = isAdmin
    ? [
        { key: 'branding', label: tr('Company profiles'), icon: <Building2 className="w-4 h-4" aria-hidden="true" /> },
        { key: 'templates', label: tr('Templates'), icon: <FileStack className="w-4 h-4" aria-hidden="true" /> },
        { key: 'users', label: tr('Users'), icon: <Users className="w-4 h-4" aria-hidden="true" /> },
        { key: 'settings', label: tr('Settings'), icon: <SlidersHorizontal className="w-4 h-4" aria-hidden="true" /> },
        { key: 'privacy', label: tr('Privacy register'), icon: <ClipboardList className="w-4 h-4" aria-hidden="true" /> },
        { key: 'health', label: tr('System health'), icon: <Server className="w-4 h-4" aria-hidden="true" /> },
        { key: 'audit', label: tr('Audit trail'), icon: <ScrollText className="w-4 h-4" aria-hidden="true" /> },
      ]
    : [{ key: 'audit', label: tr('Audit trail'), icon: <ScrollText className="w-4 h-4" aria-hidden="true" /> }];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Settings2 className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('Administration')}
        title={isAdmin ? tr('Administration') : tr('Audit trail')}
        description={
          isAdmin
            ? tr('Company branding, proposal templates, users, workspace controls, the privacy register and the audit trail.')
            : tr('A read-only record of activity in this workspace.')
        }
      />

      {tabs.length > 1 && <Tabs idBase={ID_BASE} label={tr('Administration sections')} items={tabs} value={tab} onChange={setTab} />}

      {isAdmin && (
        <>
          <TabPanel idBase={ID_BASE} tabKey="branding" active={tab === 'branding'}>
            <BrandingPanel
              profiles={profiles}
              onChanged={async () => {
                await Promise.all([refreshProfiles(), refreshAudit()]);
              }}
            />
          </TabPanel>
          <TabPanel idBase={ID_BASE} tabKey="templates" active={tab === 'templates'}>
            <TemplatesPanel
              templates={templates}
              onChanged={async () => {
                await Promise.all([refreshTemplates(), refreshAudit()]);
              }}
            />
          </TabPanel>
          <TabPanel idBase={ID_BASE} tabKey="users" active={tab === 'users'}>
            <UsersPanel currentUserId={session.userId} onChanged={refreshAudit} />
          </TabPanel>
          <TabPanel idBase={ID_BASE} tabKey="settings" active={tab === 'settings'}>
            <SettingsPanel
              // Remount with fresh defaults once the saved settings come back from the server.
              key={JSON.stringify(settings)}
              settings={settings}
              onSaved={async (next) => {
                setSettings(next);
                await refreshAudit();
              }}
            />
          </TabPanel>
          <TabPanel idBase={ID_BASE} tabKey="privacy" active={tab === 'privacy'}>
            <div className="space-y-6">
              {tab === 'privacy' && <PrivacyControlsPanel />}
              <PrivacyRegisterPanel
                records={dsrList}
                onChanged={async (next) => {
                  setDsrList(next);
                  await refreshAudit();
                }}
              />
            </div>
          </TabPanel>
          <TabPanel idBase={ID_BASE} tabKey="health" active={tab === 'health'}>
            {tab === 'health' && <SystemHealthPanel />}
          </TabPanel>
        </>
      )}

      {tabs.length > 1 ? (
        <TabPanel idBase={ID_BASE} tabKey="audit" active={tab === 'audit'}>
          <AuditPanel events={auditEvents} integrity={integrity} onRefresh={refreshAudit} />
        </TabPanel>
      ) : (
        <AuditPanel events={auditEvents} integrity={integrity} onRefresh={refreshAudit} />
      )}
    </div>
  );
}
