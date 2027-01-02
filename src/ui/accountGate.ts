/**
 * THE ROYAL MIRAGE — Accensione degli account nel sito (fase 3.0, D48, D54).
 *
 * Se il sito non e' collegato a Supabase (mancano le variabili, come oggi sul
 * sito vero) non fa niente: il gioco va come prima.
 * Se e' collegato accende il regista (src/cloud/director.ts) e mostra:
 *   - senza accesso            -> la schermata iniziale (StartScreen), solo lei;
 *   - mentre controlla         -> "Caricamento del tuo account…";
 *   - accesso fatto            -> il gioco, riallineato al salvataggio scaricato.
 *
 * Il codice degli account (Supabase) si carica solo qui, a richiesta, cosi'
 * chi apre il sito senza account collegati non lo scarica.
 */

import { isCloudEnabled } from '@/cloud/supabase';
import type { Director, DirectorState } from '@/cloud/director';
import type { SaveSummary } from '@/cloud/firstSync';
import { onLanguageChange, t } from '@/i18n';
import { div } from './dom/el';
import { toast } from './dom/Toasts';
import { openSettings } from './dom/SettingsModal';
import { StartScreen } from './dom/StartScreen';
import { openLogin } from './dom/LoginModal';
import { closeModal } from './dom/Modal';
import { openCheckEmail, openRegister } from './dom/RegisterModal';
import type { RegisterHandlers } from './dom/RegisterModal';
import { openAlreadyConfirmed, openEmailConfirmed, openLinkExpired, openLinkInvalid, openRecoveryLinkInvalid } from './dom/EmailCards';
import { codeSettled } from './dom/CodeScreen';
import type { CodeHandoff } from './dom/codeAnimation';
import { openForgot, openNewPassword } from './dom/PasswordModals';
import { forgetPendingEmail, forgetSignup, linkFlow, linkRedirect, linkTag, parseAuthRedirect, pendingEmail, rememberPendingEmail, signupByTag, signupDone, signupTag, signupWaiting, wasWaiting } from '@/cloud/emailLink';
import { maskEmail } from '@/cloud/registerRules';
import { getLanguage } from '@/i18n';
import { bus } from '@/state/events';
import { getRemember } from '@/cloud/supabase';
import { shell } from './Shell';
import { setAccountEntry, type AvatarView } from './accountEntry';
import { setSaveStatus, type SaveStatus } from './saveStatus';
import { setSettingsAccount } from './settingsAccount';
import { installHomeTip } from './dom/HomeTip';
import { onTabPaused } from './tabGuard';
import { notice } from './dom/Toasts';
import { isLongAway, readLastSeen, trackLastSeen } from './lastSeen';
import { isModalOpen } from './dom/Modal';
import { scenes } from '@/core/SceneManager';
import { iconUrl, type IconName } from '@/art/images';
import { tierFor } from '@/state/progression';
import { progression } from '@/state/store';
import type { TranslationKey } from '@/i18n';

/** Scelta "Quale salvataggio tengo?" (3.11): la finestra si carica a richiesta. */
let chooseSave: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'> = async (local, other) =>
  (await import('./dom/SaveChooser')).openSaveChooser(local, other);

export function setSaveChooser(fn: typeof chooseSave): void {
  chooseSave = fn;
}

let director: Director | null = null;

export function accountDirector(): Director | null {
  return director;
}

/**
 * Accende gli account. La promessa si risolve quando si sa cosa mostrare
 * (schermata iniziale o gioco): la schermata di avvio del sito aspetta fino
 * a quel momento, cosi' non si vedono due caricamenti uno sopra l'altro.
 */
export async function installAccountGate(hostId = 'overlay'): Promise<void> {
  if (!isCloudEnabled()) return; // sito senza account collegati: tutto come prima

  // Risultato del link dell'email (3.2): va letto prima che Supabase pulisca l'indirizzo.
  const linkResult = parseAuthRedirect(location.href);
  const flow = linkFlow(location.href);
  const tag = linkTag(location.href);
  const store = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  // Velo per i controlli dopo l'apertura (es. dopo l'accesso). All'apertura
  // c'e' gia' la schermata di avvio del sito, quindi parte nascosto.
  const veil = div('go-account-veil is-hidden');
  veil.textContent = t('start.loading');
  document.body.append(veil);
  let booting = true;

  const client = async () => {
    const c = await (await import('@/cloud/supabase')).getSupabase();
    if (!c) throw new Error('Supabase non collegato');
    return c;
  };
  // Lingua delle email (3.16): segue la lingua del sito. Le email le manda
  // Supabase, che legge la lingua dai dati dell'account (D61).
  const syncEmailLang = async () => {
    try {
      const c = await client();
      const { data } = await c.auth.getSession();
      const user = data.session?.user;
      const lang = getLanguage();
      if (!user || (user.user_metadata as { lang?: string } | undefined)?.lang === lang) return;
      await c.auth.updateUser({ data: { lang } });
    } catch {
      /* senza rete: ci si riprova al prossimo accesso o cambio di lingua */
    }
  };
  bus.on('settings:changed', (p) => {
    if (p.language) void syncEmailLang();
  });
  // "Segnala un errore" (3.7): alla Edge Function report-username, con l'accesso se c'e'.
  const report = async (d: import('./dom/GuidelinesBanner').ReportData): Promise<import('./dom/GuidelinesBanner').ReportResult> => {
    const cfg = (await import('@/cloud/supabase')).readCloudConfig();
    if (!cfg) return 'unavailable';
    const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: cfg.key };
    if (d.source === 'change') {
      const { data } = await (await client()).auth.getSession();
      if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
    }
    try {
      const res = await fetch(`${cfg.url}/functions/v1/report-username`, { method: 'POST', headers, body: JSON.stringify(d) });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) return 'ok';
      return body.error === 'not_offensive' || body.error === 'format' ? body.error : 'unavailable';
    } catch {
      return 'unavailable';
    }
  };
  const username = async (): Promise<string | null> => {
    const { data } = await (await client()).auth.getUser();
    const u = data.user?.user_metadata?.username;
    return typeof u === 'string' ? u : null;
  };
  // Dopo la conferma (codice o link): "Email confermata!".
  const confirmed = async (from: CodeHandoff | null = null, byLink = false) => {
    const waiting = pendingEmail(store);
    const note = byLink ? signupByTag(tag, store) : null;
    // Il link di un'altra registrazione non tocca quella che si sta ancora aspettando.
    if (!note?.email || note.email.toLowerCase() === waiting?.toLowerCase()) forgetPendingEmail(store);
    const owner = await client().then((c) => c.auth.getUser()).then((r) => r.data.user?.id).catch(() => undefined);
    signupDone(byLink && tag ? { tag, owner } : { email: waiting, owner }, store);
    openEmailConfirmed(await username().catch(() => null), () => undefined, from);
  };
  const registerHandlers: RegisterHandlers = {
    checkUsernames: async (names, first, last) => (await import('@/cloud/register')).checkUsernames(await client(), names, first, last),
    signUp: async (d) => {
      const r = await (await import('@/cloud/register')).signUp(await client(), d, linkRedirect(location.origin, 'signup', signupTag(d.email, store)));
      if (r === 'ok') rememberPendingEmail(d.email, store);
      return r;
    },
    resend: async (email) => (await import('@/cloud/register')).resendConfirmation(await client(), email, linkRedirect(location.origin, 'signup', signupTag(email, store))),
    verifyCode: async (email, code) => (await import('@/cloud/register')).verifyCode(await client(), email, code),
    onConfirmed: (from) => void confirmed(from),
    report,
    onWrongEmail: async (email, name) => {
      forgetPendingEmail(store);
      forgetSignup(email, store);
      await (await import('@/cloud/register')).cancelPendingSignup(await client(), email, name);
    },
    lang: () => getLanguage(),
    onLogin: () => login(),
  };
  // "Continua con Google" (3.3, D24): si va da Google e si torna qui con ?link=google.
  const googleStart = async (remember = true) => {
    const r = await (await sess()).signInWithGoogle(linkRedirect(location.origin, 'google'), remember);
    if (r !== 'ok') toast(t('google.unavailable'), 'warn');
  };
  registerHandlers.onGoogleStart = () => void googleStart(true);
  // "Questa email e' gia' registrata" (3.17, P4, D73).
  registerHandlers.checkEmail = async (email) => {
    const cfg = (await import('@/cloud/supabase')).readCloudConfig();
    return cfg ? (await import('@/cloud/register')).checkSignupEmail(cfg, email) : 'unavailable';
  };
  registerHandlers.onTooManyChecks = (email) => void import('./dom/EmailCards').then((m) => m.openTooManySignups(() => login(email)));
  registerHandlers.onEmailTaken = (email) =>
    void import('./dom/EmailCards').then((m) => m.openEmailTaken(maskEmail(email), () => login(email), () => forgot(email)));
  // Data da minorenne con l'email: non c'e' ancora niente da cancellare (P73).
  registerHandlers.onUnderage = () => void import('./dom/EmailCards').then((m) => m.openUnderage(() => undefined, false));
  // "Completa la registrazione" (3.3, bozza 14): chi e' entrato con Google senza profilo.
  let googleOpen = false;
  const completeGoogle = async () => {
    if (googleOpen) return;
    googleOpen = true;
    const s = await sess();
    const info = (await s.googleInfo()) ?? { first: '', last: '', name: '', email: '' };
    const { openGoogleComplete } = await import('./dom/RegisterModal');
    const { openGoogleWelcome, openUnderage } = await import('./dom/EmailCards');
    openGoogleComplete(info, {
      ...registerHandlers,
      completeGoogle: (d) => s.completeGoogle(d),
      onGoogleCancel: () => {
        googleOpen = false;
        void s.cancelGoogle().then(() => toast(t('reg.g.cancelled'), 'info'));
      },
      onGoogleDone: (name) => {
        googleOpen = false;
        openGoogleWelcome(name, () => undefined);
      },
      refuseUnderage: () => s.refuseUnderage(),
      onUnderage: () => {
        googleOpen = false;
        openUnderage(() => undefined);
      },
    });
  };
  const register = () => openRegister(registerHandlers);
  /** L'email e' gia' confermata? Al massimo 4 secondi: la pagina non resta ferma. */
  const emailStatus = (email: string) =>
    Promise.race([registerHandlers.checkEmail!(email), new Promise<'unavailable'>((r) => window.setTimeout(() => r('unavailable'), 4000))]);
  // Link dell'email che non vale piu' (scaduto o gia' usato: Supabase non li distingue).
  const linkNotValid = async () => {
    history.replaceState(null, '', location.pathname);
    if (flow === 'recovery') return openRecoveryLinkInvalid(() => forgot());
    // Il numero nel link dice di quale registrazione e' (D83). Un numero mai visto e' di un
    // altro browser: l'email che si aspetta qui non c'entra.
    const note = signupByTag(tag, store);
    const inside = director?.get().kind === 'playing';
    // Dentro il gioco il link e' quasi sempre il proprio, gia' usato; non se e' di una
    // registrazione che qui si sta ancora aspettando (si e' dentro con un altro account).
    if (inside && !note?.email) return openAlreadyConfirmed(() => undefined);
    if (note?.done) return openAlreadyConfirmed(() => undefined, () => login());
    const email = tag ? (note?.email ?? null) : pendingEmail(store);
    // Confermata intanto altrove (es. link aperto in Chrome, registrazione in Safari)?
    // Rimandare l'email non servirebbe: non arriverebbe niente (Mirko, 26/12).
    let status = email ? await emailStatus(email) : 'unavailable';
    if (status === 'pending') signupWaiting(tag, store);
    // Link scaduto toccato piu' volte: finiti i controlli, vale la risposta di poco fa (Mirko, 26/12).
    else if ((status === 'too_many' || status === 'unavailable') && wasWaiting(note)) status = 'pending';
    if (email && status === 'registered') {
      if (email.toLowerCase() === pendingEmail(store)?.toLowerCase()) forgetPendingEmail(store);
      signupDone({ tag, email }, store);
      return openAlreadyConfirmed(() => undefined, inside ? undefined : () => login(email));
    }
    // Sicuri che non e' confermata: scaduto. Se non si riesce a saperlo, la card che va bene per tutti e due.
    if (email && (status === 'pending' || status === 'free')) {
      return openLinkExpired(
        maskEmail(email),
        async () => {
          if (await registerHandlers.resend(email)) openCheckEmail(email, registerHandlers);
          else toast(t('reg.err.unavailable'), 'warn');
        },
        () => undefined
      );
    }
    // Altro dispositivo (o controllo non riuscito): non si sa se e' scaduto o gia' usato.
    openLinkInvalid(
      () => login(email ?? ''),
      async (address) => {
        if (!(await registerHandlers.resend(address))) return false;
        rememberPendingEmail(address, store);
        openCheckEmail(address, registerHandlers);
        return true;
      },
      email ?? ''
    );
  };
  const sess = async () => (await import('@/cloud/session')).cloudSession;
  // "Password dimenticata" (3.5).
  const forgot = (prefill = ''): void =>
    openForgot(
      {
        request: async (id) => (await sess()).requestPasswordReset(id, linkRedirect(location.origin, 'recovery')),
        verify: async (id, code) => (await sess()).recoverWithCode(id, code),
        onLogin: () => login(),
      },
      prefill
    );
  // Email giusta ma non ancora confermata: si rimanda l'email e si apre il codice.
  const unconfirmed = async (email: string) => {
    await registerHandlers.resend(email);
    rememberPendingEmail(email, store);
    openCheckEmail(email, registerHandlers);
  };
  const login = (prefill?: string): void =>
    openLogin({
      prefill,
      // La sessione si carica a richiesta (stesso modulo usato dal regista).
      signIn: async (identifier, password, remember) => {
        const r = await (await sess()).signIn(identifier, password, remember);
        if (r === 'ok') greetSoon();
        return r;
      },
      rememberDefault: getRemember(),
      onRegister: () => register(),
      onForgot: (id) => forgot(id),
      onUnconfirmed: (email) => void unconfirmed(email),
      onGoogle: (remember) => void googleStart(remember), // 3.3
    });
  // "Scegli una nuova password" quando si arriva dal link o dal codice di recupero.
  let newPasswordOpen = false;
  const newPassword = () => {
    if (newPasswordOpen) return;
    newPasswordOpen = true;
    // Di chi e' la password: si chiede subito, mentre finisce la finestra del codice. Dopo 4
    // secondi si apre lo stesso, senza nome.
    const owner = async () => {
      const c = await client();
      const { data: u } = await c.auth.getUser();
      if (!u.user) return null;
      const { data } = await c.from('profiles').select('username').eq('id', u.user.id).maybeSingle();
      return { username: (data as { username?: string } | null)?.username ?? null, email: u.user.email ?? '' };
    };
    const known = Promise.race([owner().catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), 4000))]);
    // Dopo che la finestra del codice si e' chiusa.
    void Promise.all([known, codeSettled()]).then(([who, from]) => window.setTimeout(() =>
      openNewPassword({
        who,
        from,
        save: async (pw) => {
          const r = await (await sess()).setNewPassword(pw);
          if (r === 'ok') newPasswordOpen = false;
          return r;
        },
        onCancel: () => {
          newPasswordOpen = false;
          void sess().then((s) => s.signOut());
        },
      })
    , 0));
  };
  // ── Account (3.6a) ────────────────────────────────────────────────────────
  type ProfileRow = {
    username: string;
    display_name: string;
    first_name: string;
    last_name: string;
    created_at: string;
    username_changed_at: string | null;
    display_name_changed_at: string | null;
  };
  const DAY = 86_400_000;
  const nextOf = (v: unknown) => (v ? Date.parse(String(v)) || null : null);
  // Avatar o foto dell'account (3.6d): l'icona subito, la foto dal browser e poi aggiornata.
  const avatarView = async (avatar: string | null | undefined, userId: string | null): Promise<AvatarView> => {
    const av = await import('@/cloud/avatar');
    const p = av.parseAvatar(avatar);
    if (p.kind === 'icon') return { src: iconUrl(p.name as IconName), photo: false };
    if (p.kind === 'photo' && userId) {
      const cached = av.cachedPhoto(userId, store);
      const fresh = av.photoUrl(await client(), userId, p.version, store);
      if (cached) {
        void fresh.then((src) => {
          if (src && src !== cached) {
            const sxP = sess();
            void sxP.then((sx) => {
              const n = sx.get().profile?.displayName ?? null;
              if (n) {
                setAccountEntry(n, openAccountWindow, { src, photo: true });
                shell.refreshViews();
              }
            });
          }
        });
        return { src: cached, photo: true };
      }
      const src = await fresh;
      return { src, photo: !!src };
    }
    return { src: null, photo: false };
  };
  // Impostazioni con l'account (3.14): backup online, copie, "Cancella tutto".
  const settingsHooks = (userId: string, username: string) => ({
    userId,
    username,
    details: async () => {
      const c = await client();
      const [{ data: u }, { data: p, error }, { data: sv }] = await Promise.all([
        c.auth.getUser(),
        c.from('profiles').select('username, display_name, first_name, last_name, birth_date, created_at, avatar').eq('id', userId).maybeSingle(),
        c.from('player_saves').select('updated_at, extra').eq('user_id', userId).maybeSingle(),
      ]);
      if (error || !p || !u.user) return null;
      const r = p as { username: string; display_name: string; first_name: string; last_name: string; birth_date: string | null; created_at: string; avatar: string | null };
      const save = sv as { updated_at: string; extra: Record<string, string> | null } | null;
      const { DEVICE_EXTRA_KEY, deviceLabelIn } = await import('@/cloud/firstSync');
      const kind = (await import('@/cloud/avatar')).parseAvatar(r.avatar).kind;
      const ways = (u.user.app_metadata?.providers as string[] | undefined) ?? [];
      return {
        username: r.username,
        displayName: r.display_name,
        firstName: r.first_name,
        lastName: r.last_name,
        email: u.user.email ?? '',
        birthDate: r.birth_date,
        createdAt: Date.parse(r.created_at),
        password: ways.includes('email'),
        google: ways.includes('google'),
        birthdayEmails: u.user.user_metadata?.birthday_emails === true,
        avatar: kind === 'none' ? null : kind,
        savedAt: save ? Date.parse(save.updated_at) : null,
        device: deviceLabelIn(save?.extra?.[DEVICE_EXTRA_KEY] ?? null, getLanguage()),
      };
    },
    legacyImport: async () => {
      try {
        const { data, error } = await (await client()).from('legacy_imports').select('imported_at').eq('user_id', userId).maybeSingle();
        if (error) return 'offline' as const;
        const at = (data as { imported_at?: string } | null)?.imported_at;
        return at ? Date.parse(at) : null;
      } catch {
        return 'offline' as const;
      }
    },
    importLegacy: async (file: import('@/cloud/firstSync').LocalCopy) => (await import('@/cloud/bridge')).gameImportLegacy(await client(), userId, director?.autoSync() ?? null, file),
    wipe: async (mode: 'here' | 'everywhere') => {
      const [{ gameLeaveDeps }, { wipeEverywhere, wipeHereOnly }] = await Promise.all([import('@/cloud/bridge'), import('@/cloud/leave')]);
      const deps = gameLeaveDeps(await client(), userId, director?.autoSync() ?? null);
      return mode === 'here' ? wipeHereOnly(deps) : wipeEverywhere(deps);
    },
    describeOwner: async (owner: import('@/cloud/restore').BackupOwner) => (await import('@/cloud/bridge')).gameDescribeBackupOwner(await client(), owner),
  });
  const refreshEntry = async () => {
    const sx = await sess();
    const st = sx.get();
    const name = st.profile?.displayName ?? null;
    setSettingsAccount(name && st.userId && st.profile ? settingsHooks(st.userId, st.profile.username) : null);
    if (name && st.userId) void syncEmailLang();
    const view = name ? await avatarView(st.profile?.avatar, st.userId) : { src: null, photo: false };
    setAccountEntry(name, name ? openAccountWindow : null, view, st.profile?.username ?? null);
    shell.refreshViews();
  };
  // "Bentornato, Mirko" (D77): dopo un accesso vero, o riaprendo il sito dopo
  // almeno 12 ore o una notte (3.18i), non a ogni apertura.
  // Aspetta che il salvataggio sia arrivato: il saldo e' quello giusto.
  let greet = false;
  const tryGreet = async () => {
    if (!greet || director?.get().kind !== 'playing') return;
    greet = false;
    const name = (await sess()).get().profile?.displayName;
    if (!name) return;
    const [{ showWelcomeBack }, { wallet }] = await Promise.all([import('./dom/WelcomeBack'), import('@/state/store')]);
    showWelcomeBack(name, wallet().balance);
  };
  // Regalo di compleanno (4.6): lo si chiede al database entrando, tornando sulla scheda dopo un po'
  // e quando si e' calmi si apre la card, una volta al giorno (D119).
  let giftAsked = 0;
  let giftTimer = 0;
  const checkGift = async (force = false): Promise<void> => {
    if (director?.get().kind !== 'playing' || (!force && Date.now() - giftAsked < 10 * 60_000)) return;
    giftAsked = Date.now();
    const [{ askGift, claimGift }, bday, c, s] = await Promise.all([import('@/cloud/birthday'), import('./birthday'), client(), sess()]);
    const userId = s.get().userId;
    const answer = await askGift(c).catch(() => ({ status: 'unknown' }) as const);
    if (answer.status === 'unknown') giftAsked = Date.now() - 9 * 60_000; // senza risposta si riprova dopo un minuto
    if (!userId || director?.get().kind !== 'playing' || s.get().userId !== userId) return;
    bday.applyGift(answer, async (slot) => claimGift(await client(), slot));
    window.clearInterval(giftTimer);
    if (!bday.shouldOpenGift(userId, store)) return;
    // Niente sopra altro: si aspetta la home, senza finestre ne' il saluto.
    giftTimer = window.setInterval(() => {
      if (director?.get().kind !== 'playing' || !bday.waitingGift()) return window.clearInterval(giftTimer);
      const boot = document.getElementById('boot');
      const busy = isModalOpen() || scenes.currentName !== 'atmosphere' || (boot && !boot.classList.contains('done')) || document.hidden || document.querySelector('.go-welcome, .go-veil.is-on, .go-layer, .go-tut');
      if (busy || booting) return;
      window.clearInterval(giftTimer);
      bday.markGiftSeen(userId, store);
      void bday.openGift();
    }, 700);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkGift();
  });
  const greetSoon = () => {
    greet = true;
    void tryGreet();
  };
  const syncName = async () => {
    await (await sess()).refresh();
    await refreshEntry();
  };
  const openAccountWindow = (): void =>
    void import('./dom/AccountModal').then(({ openAccount }) =>
      openAccount({
        load: async () => {
          const c = await client();
          const { data: u } = await c.auth.getUser();
          if (!u.user) return null;
          const { data } = await c
            .from('profiles')
            .select('username, display_name, first_name, last_name, created_at, username_changed_at, display_name_changed_at, avatar')
            .eq('id', u.user.id)
            .maybeSingle();
          const p = data as ProfileRow | null;
          if (!p) return null;
          const created = Date.parse(p.created_at);
          const dn = p.display_name_changed_at ? Date.parse(p.display_name_changed_at) + 7 * DAY : null;
          const un = (p.username_changed_at ? Date.parse(p.username_changed_at) : created) + 30 * DAY;
          return {
            username: p.username,
            displayName: p.display_name,
            firstName: p.first_name,
            lastName: p.last_name,
            email: u.user.email ?? '',
            createdAt: created,
            displayNameNext: dn,
            usernameNext: un,
            birthdayEmails: u.user.user_metadata?.birthday_emails === true,
            tierKey: tierFor(progression().xp).key as TranslationKey,
            avatar: (p as ProfileRow & { avatar?: string | null }).avatar ?? null,
            avatarView: await avatarView((p as ProfileRow & { avatar?: string | null }).avatar, u.user.id),
          };
        },
        changeDisplayName: async (name) => {
          const { data, error } = await (await client()).rpc('change_display_name', { p_display_name: name });
          const r = (data ?? {}) as { status?: string; next_change_at?: string };
          if (!error && r.status === 'ok') await syncName();
          return { status: error ? 'unavailable' : r.status ?? 'unavailable', next: nextOf(r.next_change_at) };
        },
        checkUsername: async (name, first, last) =>
          (await (await import('@/cloud/register')).checkUsernames(await client(), [name], first, last))[name] ?? 'taken',
        changeUsername: async (name) => {
          const { data, error } = await (await client()).rpc('change_username', { p_username: name });
          const r = (data ?? {}) as { status?: string; next_change_at?: string };
          if (!error && r.status === 'ok') await syncName();
          return { status: error ? 'unavailable' : r.status ?? 'unavailable', next: nextOf(r.next_change_at) };
        },
        setBirthdayEmails: async (on) => !(await (await client()).auth.updateUser({ data: { birthday_emails: on } })).error,
        leave: async (everywhere, force) => (director ? director.leave({ everywhere, force }) : 'ok'),
        changePassword: async (current, pw) => (await sess()).changePassword(current, pw),
        onForgot: (username) => forgot(username),
        deleteAccount: async (password) => {
          const c = await client();
          // La foto (3.6d) Supabase non la cancella da sola: si toglie prima il file,
          // ma solo dopo aver controllato la password (con quella sbagliata non si perde niente).
          const sx = await sess();
          const uid = sx.get().userId;
          const av = await import('@/cloud/avatar');
          if (uid && av.parseAvatar(sx.get().profile?.avatar).kind === 'photo') {
            const { data: who } = await c.auth.getUser();
            const email = who.user?.email;
            const check = email ? await c.auth.signInWithPassword({ email, password }) : null;
            if (!check || check.error) return check?.error?.status === 429 ? 'too_many' : 'wrong_password';
            await av.deletePhotoFile(c, uid, store);
          }
          const { data, error } = await c.rpc('delete_my_account', { p_password: password });
          const status = error ? 'unavailable' : ((data ?? {}) as { status?: string }).status ?? 'unavailable';
          if (status !== 'ok') return status;
          // Online non c'e' piu' niente: via dal browser tutto quello dell'account (D47), poi senza accesso.
          director?.afterDeleted();
          await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
          return 'ok';
        },
        preparePdf: async () => (await import('./myData')).preparePdf(),
        report,
        chooseIcon: async (icon) => {
          const c = await client();
          const uid = (await sess()).get().userId;
          if (!uid) return 'unavailable';
          const av = await import('@/cloud/avatar');
          const had = av.parseAvatar((await sess()).get().profile?.avatar).kind === 'photo';
          const r = await av.chooseIcon(c, uid, icon, had, store);
          if (r.status === 'ok') await syncName();
          return r.status;
        },
        uploadPhoto: async (jpeg) => {
          const uid = (await sess()).get().userId;
          if (!uid) return 'unavailable';
          const r = await (await import('@/cloud/avatar')).uploadPhoto(await client(), uid, jpeg, store);
          if (r.status === 'ok') await syncName();
          return r.status;
        },
        removePhoto: async () => {
          const uid = (await sess()).get().userId;
          if (!uid) return 'unavailable';
          const r = await (await import('@/cloud/avatar')).removePhoto(await client(), uid, store);
          if (r.status === 'ok') await syncName();
          return r.status;
        },
      })
    );

  const start = new StartScreen({
    onRegister: () => register(),
    onLogin: () => login(), // 3.4
    onSettings: () => openSettings(() => start.retranslate()),
    onGoogle: () => void googleStart(true), // 3.3: con Google "Ricordami" e' acceso (D26)
  });
  document.getElementById(hostId)?.append(start.root);
  onLanguageChange(() => {
    start.retranslate();
    veil.textContent = t('start.loading');
  });

  let last: DirectorState['kind'] = 'loading';
  const apply = (s: DirectorState) => {
    switch (s.kind) {
      case 'loading':
      case 'syncing':
      case 'choosing':
        if (!booting) veil.classList.remove('is-hidden');
        break;
      case 'signed-out':
        greet = false;
        // Usciti da un altro dispositivo con una finestra aperta (es. Account): si chiude.
        if (last === 'playing' || last === 'waiting-network' || last === 'problem') closeModal();
        // Si dice sempre il perche', comunque se ne sia accorto il sito (P59).
        if (s.elsewhere) notice({ title: t('session.revokedTitle'), text: t('session.revokedText'), kind: 'info', ms: 12000 });
        setAccountEntry(null, null);
        setSettingsAccount(null);
        giftAsked = 0;
        void import('./birthday').then((b) => b.clearGift());
        shell.refreshViews();
        veil.classList.add('is-hidden');
        start.show();
        break;
      case 'needs-profile': // 3.3: "Completa la registrazione"
        veil.classList.add('is-hidden');
        start.show();
        if (!booting) void completeGoogle();
        break;
      case 'recovery': // 3.5: "Scegli una nuova password"
        veil.classList.add('is-hidden');
        start.show();
        if (!booting) newPassword();
        break;
      case 'disabled':
      case 'playing':
      case 'waiting-network':
      case 'problem':
        veil.classList.add('is-hidden');
        start.hide();
        if (s.kind !== 'disabled') void refreshEntry();
        // Il primo accesso puo' aver scaricato il salvataggio: home e sala lo mostrano.
        if (last === 'syncing' || last === 'choosing') shell.refreshViews();
        void tryGreet();
        if (s.kind === 'playing') void checkGift();
        break;
    }
    last = s.kind;
  };

  try {
    const { createGameDirector } = await import('@/cloud/bridge');
    director = await createGameDirector((local, other) => chooseSave(local, other));
    if (!director) {
      veil.remove();
      return;
    }
    director.subscribe(apply);
  // Lingua (3.16): dopo il primo accesso (anche con progressi scaricati) resta
  // quella di questo dispositivo, non quella del salvataggio.
  director.subscribe((st) => {
    if (st.kind !== 'playing') return;
    void import('@/state/store').then(({ getState, actions: a }) => {
      if (getState().settings.language !== getLanguage()) a.updateSettings({ language: getLanguage() });
    });
  });
  // Scheda in pausa (3.15): niente invii da qui.
  onTabPaused(() => director?.stop());
    // ── Pallino del salvataggio (3.12) e avvisi (3.13) ──────────────────────
    const { readSyncMeta } = await import('@/cloud/syncMeta');
    const { syncEvents, downloadNotice } = await import('@/cloud/syncEvents');
    const worthSaying = downloadNotice();
    // Entrando in un gioco, mentre gira la fiche: il saldo e' quello giusto? (3.18q)
    shell.beforeGame = () => director?.autoSync()?.checkNow(1000) ?? Promise.resolve();
    const saveStatus = (): SaveStatus => {
      const st = director?.get();
      if (!st) return 'hidden';
      switch (st.kind) {
        case 'playing':
          if (st.sync === 'offline') return 'offline';
          if (st.sync === 'paused-rejected') return 'problem-rejected';
          if (st.sync === 'paused-version') return 'problem-version';
          if (st.sync === 'stopped') return 'hidden';
          return readSyncMeta(store).dirty ? 'saving' : 'saved';
        case 'waiting-network':
          return 'offline';
        case 'problem':
          return 'problem-rejected';
        case 'syncing':
        case 'choosing':
          return 'saving';
        default:
          return 'hidden';
      }
    };
    const paintSave = () => setSaveStatus(saveStatus());
    director.subscribe(paintSave);
    window.setInterval(paintSave, 1500); // le giocate nuove ("Salvataggio…") si vedono nel browser
    // Avvisi: una volta sola per tipo di problema; "progressi scaricati" ogni volta.
    const shown = new Set<string>();
    const { deviceLabelIn } = await import('@/cloud/firstSync');
    syncEvents.on((e) => {
      paintSave();
      if (e.kind === 'downloaded') {
        shell.refreshViews();
        if (!worthSaying(e.changed)) return;
        const device = deviceLabelIn(e.device, getLanguage()) || t('save.downloadedOther');
        notice({ title: t('save.downloadedTitle', { device }), text: t('save.downloadedText'), kind: 'win' });
        return;
      }
      if (shown.has(e.problem)) return;
      shown.add(e.problem);
      if (e.problem === 'rejected') {
        notice({ title: t('save.rejectedTitle'), text: t('save.rejectedShort'), kind: 'warn', action: { label: t('save.whatMeans'), onClick: () => void import('./dom/SaveDot').then((m) => m.openSaveDetails('problem-rejected')) } });
      } else {
        notice({ title: t('save.versionTitle'), text: t('save.versionShort'), kind: 'info', action: { label: t('save.reload'), onClick: () => location.reload() } });
      }
    });
    await director.start();
    apply(director.get());
    // All'apertura si aspetta anche il primo accesso, se c'e' gia' un account.
    await new Promise<void>((resolve) => {
      const done = () => ['signed-out', 'needs-profile', 'recovery', 'playing', 'waiting-network', 'problem', 'disabled'].includes(director!.get().kind);
      if (done()) return resolve();
      const off = director!.subscribe(() => {
        if (done()) {
          off();
          resolve();
        }
      });
    });
    booting = false;
    installHomeTip(() => director?.get().kind === 'playing');
    if (director.get().kind === 'recovery') newPassword();
    // "Sono ancora dentro?" (3.17, P1): all'apertura, tornando sulla scheda e
    // quando un salvataggio non va online anche se la rete c'e'.
    let lastVerify = 0;
    const verifySession = async (force = false) => {
      if (director?.get().kind !== 'playing') return;
      if (!force && Date.now() - lastVerify < 20_000) return;
      lastVerify = Date.now();
      const s = await sess();
      const r = await s.verify();
      if (r === 'ok' || r === 'unknown') return;
      if (r === 'deleted') director?.afterDeleted();
      await s.signOut(false).catch(() => undefined);
      if (r === 'deleted') notice({ title: t('session.deletedTitle'), text: t('session.deletedText'), kind: 'info', ms: 12000 });
    };
    void verifySession(true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void verifySession();
    });
    director.subscribe(() => {
      if (saveStatus() === 'offline' && navigator.onLine) void verifySession();
    });
    window.setInterval(() => {
      if (saveStatus() === 'offline' && navigator.onLine) void verifySession();
    }, 30_000);
    // Anche con la scheda aperta e ferma: un controllo leggero ogni 2 minuti.
    window.setInterval(() => void verifySession(true), 120_000);
    if (director.get().kind === 'needs-profile') void completeGoogle();
    // Ritorno da Google (3.3): annullato nella pagina di Google, oppure fatto.
    if (flow === 'google') {
      history.replaceState(null, '', location.pathname);
      if (linkResult === 'expired') toast(t('google.cancelled'), 'info');
      // Appena registrato: il benvenuto e' la card "Registrazione completata!", non "Bentornato" (P71).
      else if (director.get().kind !== 'needs-profile') greetSoon();
    }
    if (linkResult === 'confirmed') {
      history.replaceState(null, '', location.pathname);
      void confirmed(null, true);
    }
    else if (linkResult === 'expired' && flow !== 'google') await linkNotValid();
    // "Bentornato" riaprendo il sito dopo tanto (3.18i). Chi arriva da un link ha gia' la sua card.
    const calm = () => director?.get().kind === 'playing' && !isModalOpen() && scenes.currentName === 'atmosphere';
    const comeBack = async () => {
      await director?.autoSync()?.checkNow(2000); // il saldo puo' essere cambiato da un altro dispositivo
      if (calm()) greetSoon();
    };
    const away = isLongAway(readLastSeen(store));
    trackLastSeen(store, () => void comeBack());
    if (away && !linkResult && flow === null) {
      const boot = document.getElementById('boot');
      const opened = () => {
        if (boot && !boot.classList.contains('done')) window.setTimeout(opened, 100);
        else if (calm()) greetSoon();
      };
      opened();
    }
  } catch (err) {
    // Supabase irraggiungibile all'avvio: meglio il gioco come prima che una pagina ferma.
    console.warn('[account] avvio non riuscito', err);
    veil.remove();
    start.hide();
  } finally {
    booting = false;
  }
}
