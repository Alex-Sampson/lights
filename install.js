export const installed = Boolean(navigator.standalone) || matchMedia('(display-mode: standalone)').matches;
export const how = /Android/.test(navigator.userAgent) ? 'In Chrome, open the menu and choose Add to Home screen.' : 'In Safari, open the menu beside the address and tap Share. Then tap View More and Add to Home Screen.';
