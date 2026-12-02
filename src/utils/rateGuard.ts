import axios from 'axios';
import { GlobalSettings, Product, ProviderRateConfig, RateAlert } from '../types';

export const DEFAULT_PROVIDER_RATE_CONFIGS: Record<string, ProviderRateConfig> = {
  '101': {
    serviceId: 101,
    serviceLabel: 'Auto Sign Copy',
    endpointSlug: '/api/v1/signcopy',
    expectedCost: 5
  },
  '102': {
    serviceId: 102,
    serviceLabel: 'Info Verification / Biometric',
    endpointSlug: '/api/v1/infoverify',
    expectedCost: 10
  },
  '103': {
    serviceId: 103,
    serviceLabel: 'ছবি বের করুন (Server Copy Pin Photo)',
    endpointSlug: '/api/v1/pinphoto',
    expectedCost: 10
  },
  '104': {
    serviceId: 104,
    serviceLabel: 'অটো এনআইডি (Auto NID PDF)',
    endpointSlug: '/api/v1/autonidpdf',
    expectedCost: 10
  },
  '105': {
    serviceId: 105,
    serviceLabel: 'স্মার্ট ভোটার (Smart Voter Search)',
    endpointSlug: '/api/v1/votersearch',
    expectedCost: 10
  },
  '111': {
    serviceId: 111,
    serviceLabel: 'ভোটার লিস্ট ডাউনলোড (Voter List)',
    endpointSlug: '/api/v1/voterlist',
    expectedCost: 20
  },
  '112': {
    serviceId: 112,
    serviceLabel: 'টিন সার্টিফিকেট (TIN Certificate)',
    endpointSlug: '/api/v1/tin',
    expectedCost: 35
  },
  '113': {
    serviceId: 113,
    serviceLabel: 'NID User Pass Set',
    endpointSlug: '/api/v1/nisuserpass',
    expectedCost: 15
  },
  '114': {
    serviceId: 114,
    serviceLabel: 'সার্ভার কপি (অফিশিয়াল - NID Verify)',
    endpointSlug: '/api/v1/nid-verify',
    expectedCost: 20
  },
  '115': {
    serviceId: 115,
    serviceLabel: 'NID to TIN Checker',
    endpointSlug: '/api/v1/nidtotinck',
    expectedCost: 2
  },
  '116': {
    serviceId: 116,
    serviceLabel: 'নগদ পিন রিসেট ফরম (Nagad PIN Reset)',
    endpointSlug: '/api/v1/nagadpinreset',
    expectedCost: 50
  }
};

export function getMergedProviderRateConfigs(globalSettings?: GlobalSettings | null): Record<string, ProviderRateConfig> {
  const stored = globalSettings?.providerRateConfigs || {};
  const merged: Record<string, ProviderRateConfig> = {};
  for (const key of Object.keys(DEFAULT_PROVIDER_RATE_CONFIGS)) {
    merged[key] = {
      ...DEFAULT_PROVIDER_RATE_CONFIGS[key],
      ...(stored[key] || {})
    };
  }
  for (const key of Object.keys(stored)) {
    if (!merged[key]) {
      merged[key] = stored[key];
    }
  }
  return merged;
}

export function extractEndpointSlug(apiUrl?: string, fallbackSlug?: string): string {
  const trimmed = String(apiUrl || '').trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      return parsed.pathname.toLowerCase();
    } catch {
      if (trimmed.startsWith('/')) return trimmed.toLowerCase();
    }
  }
  return String(fallbackSlug || '').trim().toLowerCase();
}

export function isServiceApiEnabledInSettings(serviceId: number, settings?: GlobalSettings | null): boolean {
  if (!settings) return false;
  switch (serviceId) {
    case 101: return Boolean(settings.isAutoSignApiActive);
    case 102: return Boolean(settings.isInfoVerifyApiActive);
    case 103: return Boolean(settings.isServerCopyApiActive);
    case 104: return Boolean(settings.isAutoNidApiActive);
    case 105: return Boolean(settings.isSmartVoterApiActive);
    case 111: return Boolean(settings.isVoterListApiActive);
    case 112: return Boolean(settings.isTinCertApiActive);
    case 113: return Boolean(settings.isNidPassSetApiActive);
    case 114: return Boolean(settings.isNidVerifyApiActive);
    case 115: return Boolean(settings.isNidToTinApiActive);
    case 116: return Boolean(settings.isNagadPinResetApiActive);
    default: return false;
  }
}

export function getConfiguredEndpointSlugForService(
  serviceId: number,
  settings?: GlobalSettings | null,
  fallbackSlug?: string
): string {
  if (!settings) return String(fallbackSlug || '').toLowerCase();
  const urlMap: Record<number, string | undefined> = {
    102: settings.infoVerifyApiUrl,
    103: settings.serverCopyApiUrl,
    104: settings.autoNidApiUrl,
    111: settings.voterListApiUrl,
    112: settings.tinCertApiUrl,
    113: settings.nidPassSetApiUrl,
    114: settings.nidVerifyApiUrl,
    115: settings.nidToTinApiUrl,
    116: settings.nagadPinResetApiUrl
  };
  return extractEndpointSlug(urlMap[serviceId], fallbackSlug);
}

export function getEffectiveSellingPrice(product?: Product): number {
  if (!product) return 0;
  const base = Number(product.discountPrice && product.discountPrice > 0 ? product.discountPrice : product.price);
  return Number.isFinite(base) ? base : 0;
}

export function evaluateServiceRateRisk(
  config: ProviderRateConfig,
  product: Product | undefined,
  minProfitMargin: number
): {
  effectiveCost: number;
  sellingPrice: number;
  netProfit: number;
  status: 'loss_risk' | 'rate_increased' | 'low_margin' | 'profitable';
} {
  const effectiveCost = Number(config.lastSeenCost ?? config.expectedCost ?? 0);
  const sellingPrice = getEffectiveSellingPrice(product);
  const netProfit = Number((sellingPrice - effectiveCost).toFixed(2));

  if (sellingPrice > 0 && effectiveCost >= sellingPrice) {
    return { effectiveCost, sellingPrice, netProfit, status: 'loss_risk' };
  }
  if (config.lastSeenCost !== undefined && config.lastSeenCost > config.expectedCost) {
    return { effectiveCost, sellingPrice, netProfit, status: 'rate_increased' };
  }
  if (sellingPrice > 0 && netProfit < Math.max(0, Number(minProfitMargin || 0))) {
    return { effectiveCost, sellingPrice, netProfit, status: 'low_margin' };
  }
  return { effectiveCost, sellingPrice, netProfit, status: 'profitable' };
}

export function playRateAlertSignalBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playTone = (startAt: number, freq: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + duration);
    };
    const now = ctx.currentTime;
    playTone(now, 880, 0.16);
    playTone(now + 0.2, 1046.5, 0.22);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export async function dispatchRateSignalNotifications(
  settings: GlobalSettings | null | undefined,
  title: string,
  message: string
) {
  if (!settings) return;
  const fullText = `🚨 ${title}\n\n${message}`;
  try {
    await axios.post('/api/send-sms', {
      message: `${title}: ${message}`,
      token: settings.smsGatewayToken,
      adminPhone: settings.adminPhoneNumber,
      isSmsNotifyActive: settings.isSmsNotifyActive
    });
  } catch {}

  if (settings.isTelegramNotifyActive && settings.telegramBotToken && settings.telegramChatId) {
    try {
      await axios.post(`https://api.telegram.org/bot${settings.telegramBotToken}/sendMessage`, {
        chat_id: settings.telegramChatId,
        text: fullText
      });
    } catch {}
  }

  if (settings.isWhatsappNotifyActive && settings.whatsappNotifyNumber) {
    try {
      await axios.post('/api/send-sms', {
        message: fullText,
        token: settings.smsGatewayToken,
        adminPhone: settings.whatsappNotifyNumber,
        isWhatsapp: true
      });
    } catch {}
  }
}

export function mergeRateAlerts(existing: RateAlert[] | undefined, incoming: RateAlert[]): RateAlert[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  for (const alertItem of incoming) {
    const idx = list.findIndex((a) => a.id === alertItem.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...alertItem };
    } else {
      list.unshift(alertItem);
    }
  }
  return list.slice(0, 25);
}
