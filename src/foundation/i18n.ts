import { signal } from 'nsh';
import enUS from '../locales/en-US';
import zhCN from '../locales/zh-CN';

export type LocaleMessage = string | LocaleMessages;
export type LocaleMessages = { readonly [key: string]: LocaleMessage };
export type TranslationParams = Readonly<Record<string, string | number | boolean>>;
export type LocaleBase = 'en-US' | 'zh-CN' | 'keys';

const builtInMessages: Readonly<Record<string, LocaleMessages>> = {
  'en-US': enUS as LocaleMessages,
  'zh-CN': zhCN as LocaleMessages,
};

const registeredMessages = new Map<string, LocaleMessages>(Object.entries(builtInMessages));
const currentLocale = signal('zh-CN');

function isMessages(value: LocaleMessage | undefined): value is LocaleMessages {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeMessages(base: LocaleMessages, overlay: LocaleMessages): LocaleMessages {
  const result: Record<string, LocaleMessage> = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const previous = result[key];
    result[key] = isMessages(previous) && isMessages(value) ? mergeMessages(previous, value) : value;
  }
  return result;
}

function keyMessages(messages: LocaleMessages, prefix = ''): LocaleMessages {
  return Object.fromEntries(
    Object.entries(messages).map(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return [key, isMessages(value) ? keyMessages(value, path) : path];
    }),
  ) as LocaleMessages;
}

function messageAt(messages: LocaleMessages, key: string): string | undefined {
  let value: LocaleMessage | undefined = messages;
  for (const part of key.split('.')) {
    if (!isMessages(value)) return undefined;
    value = value[part];
  }
  return typeof value === 'string' ? value : undefined;
}

function pluralChoice(message: string, params?: TranslationParams): string {
  const count = params?.count;
  if (typeof count !== 'number' || !message.includes(' | ')) return message;
  const choices = message.split(' | ');
  if (choices.length !== 2) return message;
  return count === 1 ? choices[0]! : choices[1]!;
}

function interpolate(message: string, params?: TranslationParams): string {
  return message.replace(/\{(?:'([^']*)'|([\w.-]+))\}/g, (placeholder, literal: string | undefined, name: string) => {
    if (literal !== undefined) return literal;
    const value = params?.[name];
    return value === undefined ? placeholder : String(value);
  });
}

export function setLocale(lang: string): string {
  const selected = registeredMessages.has(lang) ? lang : 'en-US';
  currentLocale.set(selected);
  return selected;
}

export function setProjectLocaleOverlay(lang: string, messages: LocaleMessages, base: LocaleBase = 'en-US'): void {
  registerProjectLocaleOverlay(lang, messages, base);
}

export function getLocale(): string {
  return currentLocale();
}

export function listLocales(): readonly string[] {
  return [...registeredMessages.keys()].sort((left, right) => left.localeCompare(right));
}

export function registerProjectLocaleOverlay(lang: string, messages: LocaleMessages, base: LocaleBase = 'en-US'): void {
  const baseMessages = base === 'keys' ? keyMessages(builtInMessages['en-US']!) : builtInMessages[base]!;
  registeredMessages.set(lang, mergeMessages(baseMessages, messages));
}

export function unregisterProjectLocale(lang: string): void {
  if (lang === 'en-US' || lang === 'zh-CN') return;
  registeredMessages.delete(lang);
  if (!registeredMessages.has(currentLocale())) currentLocale.set('en-US');
}

export function localeKeyPaths(lang: string): readonly string[] {
  const messages = registeredMessages.get(lang);
  if (!messages) return [];
  return flattenMessageKeys(messages);
}

export function flattenMessageKeys(messages: LocaleMessages, prefix = ''): string[] {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return isMessages(value) ? flattenMessageKeys(value, path) : [path];
  });
}

export function t(key: string, params?: TranslationParams): string {
  const locale = currentLocale();
  const message =
    messageAt(registeredMessages.get(locale) ?? builtInMessages['en-US']!, key) ??
    messageAt(builtInMessages['en-US']!, key) ??
    key;
  return interpolate(pluralChoice(message, params), params);
}
