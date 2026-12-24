// Features that only exist inside the Android/iPhone app: native haptics, share sheet, reminders that fire even when the app is closed,
// and the data feed for the Android home-screen widget. Everything degrades to the web behaviour when not running natively.
const cap = () => window.Capacitor;
export const isNative = () => !!cap()?.isNativePlatform?.();
const plug = (n) => cap()?.Plugins?.[n] || cap()?.registerPlugin?.(n);

export const haptic = () => { if (isNative()) plug('Haptics')?.impact?.({ style: 'LIGHT' }); else navigator.vibrate?.(15); };

export async function shareText(text, title) {
  if (!isNative()) return false;
  await plug('Share').share({ title, text, dialogTitle: title });
  return true;
}

// Hands a generated file (the pediatrician PDF) to the share sheet. Needs the Filesystem plugin (shipped from the build that adds it);
// older builds return false and the caller falls back to the web behaviour.
export async function sharePdf(bytes, filename, title) {
  if (!isNative()) return false;
  const fsp = plug('Filesystem'); if (!fsp?.writeFile) return false;
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const { uri } = await fsp.writeFile({ path: filename, data: btoa(bin), directory: 'CACHE' });
  try { await plug('Share').share({ title, files: [uri], dialogTitle: title }); } catch (e) { if (!/cancel/i.test(String(e?.message))) throw e; } // closing the sheet is not an error
  return true;
}

// ----- reminders (nap wake-up, sleep window, feed): local notifications scheduled with the phone's own alarm clock, so they work with the app closed -----
export async function askNotifyPermission() {
  if (!isNative()) return null;
  const r = await plug('LocalNotifications').requestPermissions();
  return r.display === 'granted';
}
export async function scheduleAlert(id, at, title, body) {
  const ln = plug('LocalNotifications');
  await ln.cancel({ notifications: [{ id }] });
  if (at > Date.now()) await ln.schedule({ notifications: [{ id, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
}
export const cancelAlert = (id) => plug('LocalNotifications')?.cancel?.({ notifications: [{ id }] });

// Launcher shortcuts (long-press the app icon): Android hands the chosen action to the app through the bridge plugin.
export async function takeQuick() {
  if (!isNative()) return '';
  try { return (await plug('WidgetBridge')?.takeQuick?.())?.name || ''; } catch { return ''; }
}

// ----- Home-screen widget (Android + iOS): last sleep / feed / diaper times (never anything else) -----
let lastWidget = '';
export function updateWidget(data) {
  if (!isNative() || !['android', 'ios'].includes(cap().getPlatform())) return;
  const json = JSON.stringify(data);
  if (json === lastWidget) return;
  lastWidget = json;
  plug('WidgetBridge')?.update?.({ json }).catch?.(() => {});
}
