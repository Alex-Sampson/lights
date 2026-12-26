export const installed = Boolean(navigator.standalone) || matchMedia('(display-mode: standalone)').matches;
export const how = /Android/.test(navigator.userAgent) ? 'In Chrome, open the menu and choose Add to Home screen.' : 'In Safari, tap Share, then Add to Home Screen.';
