import React, { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from '@/lib/motion';
import {
  User,
  Bell,
  Palette,
  Shield,
  Database,
  Globe,
  Keyboard,
  Trash2,
  Download,
  Users,
  Copy,
  KeyRound,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select, Checkbox } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { FormMessage } from '@/components/ui/FormMessage';
import { UserAppearance } from '@/components/settings/UserAppearance';
import { useAppStore } from '@/store/appStore';
import { authApi, projectsApi, type ProjectMember } from '@/lib/api';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { downloadCsv, downloadJson } from '@/lib/download';
import { isSafeOtpauthUrl } from '@/lib/utils';

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05 },
  },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 },
};

const PROJECT_ROLES = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'editor', label: 'Editor' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'director', label: 'Director' },
];

const canManageTeam = (globalRole: string | undefined, projectRole: string | null) => {
  if (globalRole === 'owner' || globalRole === 'admin') return true;
  return projectRole === 'owner' || projectRole === 'director' || projectRole === 'admin';
};

const MfaSecurityPanel: React.FC = () => {
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaRecommended, setMfaRecommended] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupUrl, setSetupUrl] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refreshProfile = useCallback(async () => {
    setLoadingProfile(true);
    const res = await authApi.getCurrentUser();
    if (res.success && res.data) {
      setMfaEnabled(!!res.data.mfaEnabled);
      setMfaRecommended(!!res.data.mfaRecommended);
    }
    setLoadingProfile(false);
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const startSetup = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await authApi.setupMfa();
    if (!res.success || !res.data) {
      setError(res.error || 'Could not start MFA setup');
    } else {
      setSetupSecret(res.data.secret);
      setSetupUrl(isSafeOtpauthUrl(res.data.otpauthUrl) ? res.data.otpauthUrl : null);
      setBackupCodes(null);
    }
    setBusy(false);
  };

  const confirmSetup = async () => {
    if (!confirmCode.trim()) return;
    setBusy(true);
    setError(null);
    const res = await authApi.confirmMfa(confirmCode.trim());
    if (!res.success || !res.data) {
      setError(res.error || 'Invalid code');
    } else {
      setMfaEnabled(true);
      setBackupCodes(res.data.backupCodes);
      setSetupSecret(null);
      setSetupUrl(null);
      setConfirmCode('');
      setMessage('Two-factor authentication is now enabled.');
    }
    setBusy(false);
  };

  const disableMfa = async () => {
    setBusy(true);
    setError(null);
    const res = await authApi.disableMfa(disablePassword, disableCode.trim());
    if (!res.success) {
      setError(res.error || 'Could not disable MFA');
    } else {
      setMfaEnabled(false);
      setDisablePassword('');
      setDisableCode('');
      setMessage('MFA has been disabled.');
      setBackupCodes(null);
    }
    setBusy(false);
  };

  const regenerateCodes = async () => {
    setBusy(true);
    setError(null);
    const res = await authApi.regenerateBackupCodes();
    if (!res.success || !res.data) {
      setError(res.error || 'Could not regenerate backup codes. Sign in again with MFA if needed.');
    } else {
      setBackupCodes(res.data.backupCodes);
      setMessage('New backup codes generated. Previous codes no longer work.');
    }
    setBusy(false);
  };

  let mfaBadge = <Badge variant="default">Off</Badge>;
  if (mfaEnabled) mfaBadge = <Badge variant="success">Enabled</Badge>;
  else if (mfaRecommended) mfaBadge = <Badge variant="warning">Recommended for your role</Badge>;

  return (
    <Card variant="default">
      <CardHeader
        title="Two-factor authentication"
        subtitle="Protect your account with an authenticator app"
        action={mfaBadge}
      />
      {loadingProfile && <p className="text-sm text-earth-500 mt-4">Loading security status…</p>}
      {!loadingProfile && (
        <div className="space-y-4 mt-4">
          {error && <FormMessage ok={false}>{error}</FormMessage>}
          {message && <FormMessage ok>{message}</FormMessage>}

          {!mfaEnabled && !setupSecret && (
            <Button variant="primary" onClick={startSetup} disabled={busy}>
              <KeyRound className="w-4 h-4 mr-2" />
              Set up authenticator
            </Button>
          )}

          {setupSecret && (
            <div className="rounded-xl border border-grass-200 dark:border-earth-700 p-4 space-y-3">
              <p className="text-sm text-earth-600 dark:text-earth-300">
                Scan this key in Google Authenticator, Microsoft Authenticator, or similar:
              </p>
              <code className="block text-xs break-all bg-earth-50 dark:bg-earth-800 p-2 rounded-lg">{setupSecret}</code>
              {isSafeOtpauthUrl(setupUrl) && (
                <a href={setupUrl} className="text-sm text-grass-600 hover:underline break-all" target="_blank" rel="noopener noreferrer">
                  Open otpauth link
                </a>
              )}
              <Input
                label="6-digit verification code"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                placeholder="000000"
              />
              <Button variant="primary" onClick={confirmSetup} disabled={busy || !confirmCode.trim()}>
                Confirm and enable MFA
              </Button>
            </div>
          )}

          {mfaEnabled && (
            <div className="space-y-4">
              <Button variant="outline" size="sm" onClick={regenerateCodes} disabled={busy}>
                Regenerate backup codes
              </Button>
              <div className="grid max-w-md gap-3 pt-2 border-t border-grass-100 dark:border-earth-700">
                <p className="text-sm font-medium text-earth-700 dark:text-earth-200">Disable MFA</p>
                <Input label="Current password" type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} />
                <Input label="Authenticator or backup code" value={disableCode} onChange={(e) => setDisableCode(e.target.value)} />
                <Button variant="outline" onClick={disableMfa} disabled={busy}>
                  Turn off two-factor
                </Button>
              </div>
            </div>
          )}

          {backupCodes && backupCodes.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-4">
              <p className="text-sm font-medium text-amber-900 dark:text-amber-100">Save these backup codes now</p>
              <p className="text-xs text-amber-800 dark:text-amber-200 mt-1">Each code works once. Store them somewhere safe.</p>
              <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm">
                {backupCodes.map((code) => (
                  <li key={code} className="bg-white dark:bg-earth-800 rounded px-2 py-1">{code}</li>
                ))}
              </ul>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => navigator.clipboard.writeText(backupCodes.join('\n'))}
              >
                <Copy className="w-4 h-4 mr-2" />
                Copy all
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

const TeamPanel: React.FC = () => {
  const { user, currentProject } = useAppStore();
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [projectRole, setProjectRole] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('viewer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const manage = canManageTeam(user?.role, projectRole);

  const loadMembers = useCallback(async () => {
    if (!currentProject?.id) {
      setMembers([]);
      setProjectRole(null);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await projectsApi.getMembers(currentProject.id);
    if (!res.success) {
      setError(res.error || 'Could not load team members');
      setMembers([]);
    } else {
      const list = Array.isArray(res.data) ? res.data : [];
      setMembers(list);
      const self = list.find((m) => m.id === user?.id);
      setProjectRole(self?.role ?? null);
    }
    setLoading(false);
  }, [currentProject?.id, user?.id]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const invite = async () => {
    if (!currentProject?.id || !inviteEmail.trim()) return;
    setLoading(true);
    setError(null);
    const res = await projectsApi.addMember(currentProject.id, { email: inviteEmail.trim(), role: inviteRole });
    if (!res.success) setError(res.error || 'Invite failed');
    else {
      setInviteEmail('');
      await loadMembers();
    }
    setLoading(false);
  };

  const updateRole = async (memberId: string, role: string) => {
    if (!currentProject?.id) return;
    setError(null);
    const res = await projectsApi.updateMember(currentProject.id, memberId, { role });
    if (!res.success) setError(res.error || 'Could not update role');
    else await loadMembers();
  };

  const confirm = useConfirm();
  const remove = async (memberId: string) => {
    if (!currentProject?.id) return;
    if (!(await confirm({ title: 'Remove team member?', message: 'They will lose access to this project immediately.', confirmText: 'Remove', variant: 'danger' }))) return;
    const res = await projectsApi.removeMember(currentProject.id, memberId);
    if (!res.success) setError(res.error || 'Could not remove member');
    else await loadMembers();
  };

  return (
    <Card variant="default">
      <CardHeader
        title="Project team"
        subtitle={currentProject ? `Members for ${currentProject.name}` : 'Select a project in the header to manage its team'}
        action={<Users className="w-5 h-5 text-earth-400" />}
      />
      {error && <p role="alert" className="text-sm text-error-600 mt-4">{error}</p>}
      {!currentProject && (
        <p className="text-sm text-earth-500 mt-4">No project selected.</p>
      )}
      {currentProject && (
        <div className="mt-4 space-y-4">
          {manage && (
            <div className="grid md:grid-cols-3 gap-3 items-end">
              <Input label="Email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="colleague@company.com" />
              <Select label="Role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} options={PROJECT_ROLES} />
              <Button variant="primary" onClick={invite} disabled={loading || !inviteEmail.trim()}>
                Invite member
              </Button>
            </div>
          )}
          {!manage && (
            <p className="text-sm text-earth-500">You can view members. Only directors and owners can invite or change roles.</p>
          )}
          {loading && <p className="text-sm text-earth-500">Loading members…</p>}
          <ul className="divide-y divide-grass-100 dark:divide-earth-700">
            {members.map((member) => (
              <li key={member.id} className="py-3 flex flex-wrap items-center gap-3 justify-between">
                <div>
                  <p className="font-medium text-earth-800 dark:text-earth-100">{member.name}</p>
                  <p className="text-sm text-earth-500">{member.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {manage && member.id !== user?.id && member.role !== 'owner' && member.role !== 'admin' ? (
                    <>
                      <Select
                        value={member.role}
                        onChange={(e) => updateRole(member.id, e.target.value)}
                        options={PROJECT_ROLES}
                        className="min-w-[8rem]"
                      />
                      <Button variant="outline" size="sm" onClick={() => remove(member.id)}>
                        Remove
                      </Button>
                    </>
                  ) : (
                    <Badge variant="grass">{member.role}</Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!loading && members.length === 0 && (
            <p className="text-sm text-earth-500">No members listed for this project.</p>
          )}
        </div>
      )}
    </Card>
  );
};

const PasswordForm: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <Card>
      <h3 className="text-lg font-semibold text-earth-800 dark:text-earth-100">Change password</h3>
      <div className="mt-4 grid max-w-md gap-3">
        <Input label="Current password" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
        <Input label="New password" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
        {error && <FormMessage ok={false}>{error}</FormMessage>}
        {message && <FormMessage ok>{message}</FormMessage>}
        <Button
          variant="primary"
          onClick={async () => {
            setError(null);
            setMessage(null);
            const response = await authApi.changePassword(currentPassword, newPassword);
            if (!response.success) setError(response.error || 'Could not change password');
            else {
              setMessage('Password updated. Other signed-in sessions have been signed out.');
              setCurrentPassword('');
              setNewPassword('');
            }
          }}
        >
          Update password
        </Button>
      </div>
    </Card>
  );
};

interface Preferences {
  notifications: Record<string, { email: boolean; push: boolean }>;
  language: string;
  timezone: string;
  dateFormat: string;
  numberFormat: string;
}

const PREFS_KEY = 'esg.preferences';

const notificationItems = [
  { id: 'report_complete', label: 'Report Generation Complete', description: 'When a report finishes generating', email: true, push: true },
  { id: 'approval_required', label: 'Activity Approval Required', description: 'When activities need your review', email: true, push: true },
  { id: 'project_updates', label: 'Project Updates', description: 'Changes to projects you are a member of', email: true, push: false },
  { id: 'weekly_summary', label: 'Weekly Summary', description: 'Weekly digest of emissions and activities', email: true, push: false },
  { id: 'announcements', label: 'System Announcements', description: 'Important updates and new features', email: true, push: false },
];

function defaultPreferences(): Preferences {
  return {
    notifications: Object.fromEntries(notificationItems.map((n) => [n.id, { email: n.email, push: n.push }])),
    language: 'en',
    timezone: 'UTC',
    dateFormat: 'MM/DD/YYYY',
    numberFormat: '1,234.56',
  };
}

function loadPreferences(): Preferences {
  const defaults = defaultPreferences();
  try {
    const stored = JSON.parse(globalThis.localStorage.getItem(PREFS_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return defaults;
    return {
      ...defaults,
      ...stored,
      notifications: { ...defaults.notifications, ...stored.notifications },
    };
  } catch {
    return defaults;
  }
}

const settingsTabIds = ['appearance', 'profile', 'notifications', 'security', 'team', 'data', 'language', 'shortcuts'] as const;

export const Settings: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(() => {
    const segment = location.pathname.replace(/^\/settings\/?/, '').split('/')[0];
    return (settingsTabIds as readonly string[]).includes(segment) ? segment : 'appearance';
  });
  const { user, setUser } = useAppStore();

  const userInitials = user?.name ? user.name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() : 'U';
  const userFirstName = user?.name ? user.name.split(' ')[0] || '' : '';
  const userLastName = user?.name ? user.name.split(' ').slice(1).join(' ') || '' : '';

  const confirm = useConfirm();

  const [firstName, setFirstName] = useState(userFirstName);
  const [lastName, setLastName] = useState(userLastName);
  const [organization, setOrganization] = useState(user?.organization || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [prefs, setPrefs] = useState<Preferences>(loadPreferences);
  const [prefsMessage, setPrefsMessage] = useState<string | null>(null);
  const [dataMessage, setDataMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setFirstName(userFirstName);
    setLastName(userLastName);
    setOrganization(user?.organization || '');
  }, [userFirstName, userLastName, user?.organization]);

  const saveProfile = async () => {
    const name = `${firstName} ${lastName}`.trim();
    if (!name) {
      setProfileMessage({ ok: false, text: 'Please enter your name.' });
      return;
    }
    setSavingProfile(true);
    setProfileMessage(null);
    const res = await authApi.updateProfile({ name, company: organization.trim() });
    if (res.success && user) {
      setUser({ ...user, name, organization: organization.trim() });
      setProfileMessage({ ok: true, text: 'Profile saved.' });
    } else {
      setProfileMessage({ ok: false, text: res.error || 'Could not save your profile.' });
    }
    setSavingProfile(false);
  };

  const savePrefs = () => {
    try {
      globalThis.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      setPrefsMessage('Preferences saved on this device.');
    } catch {
      setPrefsMessage('Could not save preferences (browser storage is unavailable).');
    }
  };

  const updateNotification = (id: string, channel: 'email' | 'push', value: boolean) => {
    setPrefsMessage(null);
    setPrefs((prev) => ({
      ...prev,
      notifications: { ...prev.notifications, [id]: { ...prev.notifications[id], [channel]: value } },
    }));
  };

  const exportProjects = async (format: 'json' | 'csv') => {
    setDataMessage(null);
    const res = await projectsApi.getAll();
    const list = Array.isArray(res.data) ? res.data : (res.data as { projects?: unknown[] } | undefined)?.projects || [];
    if (!res.success || list.length === 0) {
      setDataMessage({ ok: false, text: res.error || 'There are no projects to export yet.' });
      return;
    }
    const rows = list as Array<Record<string, unknown>>;
    if (format === 'json') {
      downloadJson('projects.json', rows);
    } else {
      const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
      downloadCsv('projects.csv', [
        columns,
        ...rows.map((row) => columns.map((col) => {
          const value = row[col];
          if (value !== null && typeof value === 'object') return JSON.stringify(value);
          return value as string | number | boolean | null | undefined;
        })),
      ]);
    }
    setDataMessage({ ok: true, text: `Exported ${rows.length} project${rows.length === 1 ? '' : 's'}.` });
  };

  const clearLocalData = async () => {
    if (!(await confirm({
      title: 'Clear data stored on this device?',
      message: 'This removes cached preferences and export history from this browser. Your account data on the server is not affected.',
      confirmText: 'Clear',
      variant: 'danger',
    }))) {
      return;
    }
    for (const key of ['esg.preferences', 'esg.exportHistory', 'esg-activities', 'esg-projects', 'esg-reports', 'esg-calculations']) {
      globalThis.localStorage.removeItem(key);
    }
    setPrefs(loadPreferences());
    setDataMessage({ ok: true, text: 'Local data cleared.' });
  };

  useEffect(() => {
    const segment = location.pathname.replace(/^\/settings\/?/, '').split('/')[0];
    if (segment && (settingsTabIds as readonly string[]).includes(segment)) {
      setActiveTab(segment);
    } else if (location.pathname === '/settings' || location.pathname === '/settings/') {
      setActiveTab('appearance');
    }
  }, [location.pathname]);

  const goToTab = (tabId: string) => {
    setActiveTab(tabId);
    void navigate(tabId === 'appearance' ? '/settings' : `/settings/${tabId}`);
  };

  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-6"
    >
      {/* Page Header */}
      <motion.div variants={item}>
        <h1 className="text-2xl font-bold text-earth-800 dark:text-earth-100">
          Settings
        </h1>
        <p className="text-earth-500 dark:text-earth-400 mt-1">
          Customize your ESG reporting experience
        </p>
      </motion.div>

      <motion.div variants={item}>
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Settings Navigation */}
          <Card variant="default" className="lg:w-64 shrink-0">
            <nav className="space-y-1">
              {[
                { id: 'appearance', name: 'Appearance', icon: Palette },
                { id: 'profile', name: 'Profile', icon: User },
                { id: 'notifications', name: 'Notifications', icon: Bell },
                { id: 'security', name: 'Security', icon: Shield },
                { id: 'team', name: 'Team', icon: Users },
                { id: 'data', name: 'Data & Export', icon: Database },
                { id: 'language', name: 'Language & Region', icon: Globe },
                { id: 'shortcuts', name: 'Keyboard Shortcuts', icon: Keyboard },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => goToTab(tab.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      activeTab === tab.id
                        ? 'bg-grass-100 dark:bg-earth-700 text-grass-700 dark:text-grass-400'
                        : 'text-earth-600 dark:text-earth-400 hover:bg-grass-50 dark:hover:bg-earth-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.name}
                  </button>
                );
              })}
            </nav>
          </Card>

          {/* Settings Content */}
          <div className="flex-1">
            {activeTab === 'appearance' && <UserAppearance />}

            {activeTab === 'profile' && (
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <Card variant="default">
                  <CardHeader
                    title="Profile Information"
                    subtitle="Update your account details"
                  />
                  <div className="space-y-4 mt-4">
                    <div className="flex items-center gap-4">
                      <div className="w-20 h-20 rounded-full bg-grass-500 flex items-center justify-center text-white text-2xl font-bold">
                        {userInitials}
                      </div>
                      <div>
                        <p className="font-medium text-earth-800 dark:text-earth-100">{user?.name || 'Your account'}</p>
                        <p className="text-sm text-earth-500 dark:text-earth-400">{user?.email}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <Input label="First Name" value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={120} />
                      <Input label="Last Name" value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={120} />
                    </div>
                    <Input label="Email" type="email" value={user?.email || ''} disabled readOnly hint="Your email is your sign-in and cannot be changed here." />
                    <Input label="Role" value={user?.role || 'viewer'} disabled readOnly hint="Roles are managed by an administrator." />
                    <Input label="Organization" value={organization} onChange={(e) => setOrganization(e.target.value)} maxLength={255} />
                  </div>
                  <div className="mt-6 flex items-center gap-3">
                    <Button variant="primary" onClick={() => void saveProfile()} disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Changes'}
                    </Button>
                    {profileMessage && (
                      <FormMessage ok={profileMessage.ok}>{profileMessage.text}</FormMessage>
                    )}
                  </div>
                </Card>
              </motion.div>
            )}

            {activeTab === 'notifications' && (
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <Card variant="default">
                  <CardHeader
                    title="Notification Preferences"
                    subtitle="Choose how you want to be notified"
                  />
                  <div className="space-y-4 mt-4">
                    {notificationItems.map((pref) => (
                      <div key={pref.id} className="flex items-center justify-between py-3 border-b border-grass-100 dark:border-earth-700 last:border-0">
                        <div>
                          <p className="font-medium text-earth-800 dark:text-earth-100">
                            {pref.label}
                          </p>
                          <p className="text-sm text-earth-500 dark:text-earth-400">
                            {pref.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-4">
                          <Checkbox
                            label="Email"
                            checked={prefs.notifications[pref.id]?.email ?? false}
                            onChange={(e) => updateNotification(pref.id, 'email', e.target.checked)}
                          />
                          <Checkbox
                            label="Push"
                            checked={prefs.notifications[pref.id]?.push ?? false}
                            onChange={(e) => updateNotification(pref.id, 'push', e.target.checked)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-sm text-earth-500 dark:text-earth-400 mt-4">
                    Preferences are stored on this device. Email and push delivery are not enabled on this server yet.
                  </p>
                  <div className="mt-4 flex items-center gap-3">
                    <Button variant="primary" onClick={savePrefs}>Save Changes</Button>
                    {prefsMessage && <output className="text-sm text-green-700">{prefsMessage}</output>}
                  </div>
                </Card>
              </motion.div>
            )}

            {activeTab === 'language' && (
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <Card variant="default">
                  <CardHeader
                    title="Language & Region"
                    subtitle="Set your preferred language and regional settings"
                  />
                  <div className="space-y-4 mt-4">
                    <Select
                      label="Language"
                      options={[{ value: 'en', label: 'English' }]}
                      value={prefs.language}
                      onChange={(e) => { setPrefsMessage(null); setPrefs({ ...prefs, language: e.target.value }); }}
                    />
                    <Select
                      label="Timezone"
                      options={[
                        { value: 'UTC', label: 'UTC' },
                        { value: 'America/New_York', label: 'Eastern Time (ET)' },
                        { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' },
                        { value: 'Europe/London', label: 'London (GMT)' },
                        { value: 'Asia/Tokyo', label: 'Tokyo (JST)' },
                      ]}
                      value={prefs.timezone}
                      onChange={(e) => { setPrefsMessage(null); setPrefs({ ...prefs, timezone: e.target.value }); }}
                    />
                    <Select
                      label="Date Format"
                      options={[
                        { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
                        { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY' },
                        { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD' },
                      ]}
                      value={prefs.dateFormat}
                      onChange={(e) => { setPrefsMessage(null); setPrefs({ ...prefs, dateFormat: e.target.value }); }}
                    />
                    <Select
                      label="Number Format"
                      options={[
                        { value: '1,234.56', label: '1,234.56' },
                        { value: '1.234,56', label: '1.234,56' },
                        { value: '1 234.56', label: '1 234.56' },
                      ]}
                      value={prefs.numberFormat}
                      onChange={(e) => { setPrefsMessage(null); setPrefs({ ...prefs, numberFormat: e.target.value }); }}
                    />
                  </div>
                  <p className="text-sm text-earth-500 dark:text-earth-400 mt-4">
                    The interface is available in English only. Regional preferences are stored on this device.
                  </p>
                  <div className="mt-4 flex items-center gap-3">
                    <Button variant="primary" onClick={savePrefs}>Save Changes</Button>
                    {prefsMessage && <output className="text-sm text-green-700">{prefsMessage}</output>}
                  </div>
                </Card>
              </motion.div>
            )}

            {activeTab === 'security' && (
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <MfaSecurityPanel />
                <PasswordForm />
              </motion.div>
            )}

            {activeTab === 'team' && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
                <TeamPanel />
              </motion.div>
            )}
            {activeTab === 'shortcuts' && (
              <Card>
                <p className="text-sm text-earth-600 dark:text-earth-300">
                  Use the large tabs at the top of the app. Left and right arrow keys move between them when a tab is focused.
                </p>
              </Card>
            )}

            {/* Data & Export Tab */}
            {activeTab === 'data' && (
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <Card variant="default">
                  <CardHeader
                    title="Export Your Data"
                    subtitle="Download your project list. Reports, activities, emission factors and audit logs are available in the Export Center."
                  />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    {([
                      { format: 'json' as const, label: 'Export projects as JSON', desc: 'Full project data for backup' },
                      { format: 'csv' as const, label: 'Export projects as CSV', desc: 'Spreadsheet compatible format' },
                    ]).map((opt) => (
                      <button
                        type="button"
                        key={opt.format}
                        onClick={() => void exportProjects(opt.format)}
                        className="flex items-center gap-3 p-4 rounded-xl border border-grass-200 dark:border-earth-700 hover:border-grass-400 dark:hover:border-earth-500 hover:bg-grass-50 dark:hover:bg-earth-800 transition-all text-left"
                      >
                        <div>
                          <p className="font-medium text-earth-800 dark:text-earth-100">{opt.label}</p>
                          <p className="text-sm text-earth-500 dark:text-earth-400">{opt.desc}</p>
                        </div>
                        <Download className="w-5 h-5 text-grass-500 ml-auto" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center gap-4 flex-wrap">
                    <Link to="/export" className="text-sm font-medium text-teal-700 dark:text-teal-300 underline">
                      Open the Export Center
                    </Link>
                    {dataMessage && (
                      <FormMessage ok={dataMessage.ok}>{dataMessage.text}</FormMessage>
                    )}
                  </div>
                </Card>

                <Card variant="default">
                  <CardHeader
                    title="Data stored on this device"
                    subtitle="Preferences and export history are kept in your browser only"
                  />
                  <div className="mt-4">
                    <Button variant="outline" size="sm" onClick={() => void clearLocalData()}>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear local data
                    </Button>
                  </div>
                </Card>
              </motion.div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default Settings;
