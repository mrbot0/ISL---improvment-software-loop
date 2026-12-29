import { useState } from 'react';
import { api } from '../../api.js';
import LanguageChoice from '../LanguageChoice.jsx';
import Menu, { MenuItem, MenuLine, Segmented } from '../Menu.jsx';
import { useToast } from '../Toast.jsx';
import PasswordDialog from '../ship/PasswordDialog.jsx';
import Keys from '../Keys.jsx';
import MySessions from '../Sessions.jsx';
import YourEditor from '../YourEditor.jsx';
import { SecondFactorDialog } from '../SecondFactor.jsx';
import { t as tr } from '../../i18n.js';
import { useInstall } from '../../install.js';

/**
 * The person at the keyboard: how the interface looks for them, and the way out.
 *
 * Shutting ISL down is here, last and separate, and not near the loop's Stop: one pauses the work and is
 * undone with a click, the other needs a terminal on the machine to be undone.
 */
export default function UserMenu({ user, role, theme, setTheme, density, setDensity, locale, setLocale, wsStatus, onShortcuts, onLogout, onShutdown, shuttingDown, collapsed }) {
  const online = wsStatus === 'online';
  const name = user.name || user.email;
  const toast = useToast();
  // The dialog lives outside the menu: the panel is gone as soon as one of its items is chosen.
  const [changing, setChanging] = useState(false);
  const [factor, setFactor] = useState(false);
  const [keys, setKeys] = useState(false);
  const [places, setPlaces] = useState(false);
  const [editor, setEditor] = useState(false);
  const install = useInstall();
  return (
    <>
    {changing && (
      <PasswordDialog
        title={tr('Change password')}
        message={tr('Your other devices are signed out, and ask for the new password. This one stays signed in. The keys of your scripts stop working.')}
        username={user.email}
        askCurrent
        confirmLabel={tr('Change password')}
        onClose={() => setChanging(false)}
        onSubmit={async (current, next) => {
          await api.changePassword(current, next);
          setChanging(false);
          toast(tr('Password changed'), { type: 'success' });
        }}
      />
    )}
    {factor && <SecondFactorDialog throughCompany={!!user.company} onClose={() => setFactor(false)} />}
    {keys && <Keys throughCompany={!!user.company} onClose={() => setKeys(false)} />}
    {places && <MySessions onClose={() => setPlaces(false)} />}
    {editor && <YourEditor onClose={() => setEditor(false)} />}
    <Menu
      side="top"
      label={tr('Your account')}
      className={`flex w-full items-center gap-2 rounded-lg text-left transition-colors hover:bg-ink-900 ${collapsed ? 'justify-center py-1.5' : 'px-1.5 py-1.5'}`}
      panelClass="w-72"
      trigger={(
        <>
          <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/20 text-[11px] font-bold uppercase text-brand-light">
            {name[0]}
            <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-ink-950 ${online ? 'bg-emerald-400' : 'bg-rose-400'}`} />
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] text-slate-300">{name}</span>
              <span className="block truncate text-[11px] text-slate-500">{role || user.role}</span>
            </span>
          )}
        </>
      )}
    >
      {(close) => (
        <>
          <div className="px-2 pb-1 pt-1.5">
            <div className="truncate font-medium text-slate-200" title={user.email}>{user.email}</div>
            <div className="mt-0.5 text-[11px] text-slate-500">{role || user.role} · {online ? tr('connected') : tr('disconnected')}</div>
          </div>
          <MenuLine />
          <Segmented label={tr('Theme')} value={theme} onChange={setTheme} options={[{ value: 'system', label: tr('As the system') }, { value: 'dark', label: tr('Dark') }, { value: 'light', label: tr('Light') }]} />
          <Segmented label={tr('Density')} value={density} onChange={setDensity} options={[{ value: 'comfortable', label: tr('Comfortable') }, { value: 'compact', label: tr('Compact') }]} />
          <LanguageChoice value={locale} onChange={setLocale} />
          <MenuLine />
          <MenuItem icon="keyboard" label={tr('Keyboard shortcuts')} onClick={() => { close(); onShortcuts(); }} />
          {user.hasPassword !== false && <MenuItem icon="key" label={tr('Change password')} onClick={() => { close(); setChanging(true); }} />}
          <MenuItem icon="shield" label={tr('Second factor')} onClick={() => { close(); setFactor(true); }} />
          <MenuItem icon="globe" label={tr('Where you are signed in')} onClick={() => { close(); setPlaces(true); }} />
          <MenuItem icon="edit" label={tr('Your editor')} onClick={() => { close(); setEditor(true); }} />
          <MenuItem icon="code" label={tr('Keys for scripts')} onClick={() => { close(); setKeys(true); }} />
          <MenuItem icon="file" label={tr('A copy of my data')} onClick={() => { close(); location.assign('/api/auth/my-data'); }} />
          {install && <MenuItem icon="download" label={tr('Install ISL as an app')} onClick={() => { close(); install(); }} />}
          <MenuItem icon="logout" label={tr('Sign out')} onClick={() => { close(); onLogout(); }} />
          {onShutdown && (
            <>
              <MenuLine />
              <MenuItem icon="power" tone="danger" label={shuttingDown ? tr('Shutting down…') : tr('Shut down ISL')} disabled={shuttingDown} onClick={() => { close(); onShutdown(); }} />
            </>
          )}
        </>
      )}
    </Menu>
    </>
  );
}
