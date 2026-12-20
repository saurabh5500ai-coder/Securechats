/**
 * Pickers (photos, documents, camera) send the app to the background on Android.
 * While one is open we don't want the background timer to lock the app.
 */
let pickerOpen = false;

export function isPickerOpen() {
  return pickerOpen;
}

export async function withPicker<T>(fn: () => Promise<T>): Promise<T> {
  pickerOpen = true;
  try {
    return await fn();
  } finally {
    // Give AppState a moment to report "active" before re-enabling the lock.
    setTimeout(() => (pickerOpen = false), 1500);
  }
}
