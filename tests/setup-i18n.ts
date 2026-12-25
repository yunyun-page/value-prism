import { setLocaleDictionary } from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';

// Pre-populate the in-memory i18n cache for synchronous renderToStaticMarkup unit tests
// without bundling dictionaries into production client entry code.
setLocaleDictionary('en', en);
setLocaleDictionary('ko', ko);
