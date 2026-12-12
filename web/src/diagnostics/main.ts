import '../style.css';
import { mountDiagnostics } from './panel';

const language = new URL(location.href).searchParams.get('lang') === 'en' ? 'en' : 'th';
document.documentElement.lang = language;
document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
mountDiagnostics(document.querySelector<HTMLElement>('#diagnostics')!, {
  language, onClose: () => location.assign(import.meta.env.BASE_URL),
});
