// بديل firebase/app للنسخة التجريبية
export function initializeApp(config, name = '[DEFAULT]') { return { name, options: config }; }
export async function deleteApp() {}
