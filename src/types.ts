import { Timestamp } from './firebase';

export interface UserProfile {
  uid: string;
  userId?: string;
  email: string;
  role: 'user' | 'admin' | 'sub-admin';
  adminArea?: string;
  division?: string;
  district?: string;
  upazila?: string;
  union?: string;
  ward?: string;
  village?: string;
  balance: number;
  displayName?: string;
  photoURL?: string;
  createdAt?: Timestamp;
  isPremium?: boolean;
  isVerified?: boolean;
  whatsapp?: string;
  password?: string;
  apiKey?: string;
  isBlocked?: boolean;
  isApproved?: boolean;
  approvedAt?: any;
  isApiEnabled?: boolean;
  themeColor?: string;
  isWhatsAppVerified?: boolean;
  registrationIp?: string;
  registrationIsp?: string;
  registrationDevice?: string;
  isSuspiciousGovt?: boolean;
  suspiciousReason?: string;
}

export interface Order {
  id?: string;
  uid: string;
  area?: string;
  serviceId: number;
  serviceTitle: string;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  data: string;
  price: number;
  createdAt: Timestamp;
  adminNote?: string;
  userEmail?: string;
  resultFile?: string;
  fileURL?: string;
  fileURLs?: string[];
  senderNumber?: string;
  trxID?: string;
  successLink?: string;
  oneTimeDownload?: boolean;
  downloadCount?: number;
  isDownloadExpired?: boolean;
  isCopyExpired?: boolean;
  downloadedAt?: any;
}

export interface Product {
  id: number;
  titleBn: string;
  titleEn: string;
  category: string;
  price: number;
  discountPrice?: number | null;
  shortDescription?: string | null;
  fullDescription?: string | null;
  deliveryTime?: string | null;
  requiredDocuments?: string | null;
  instructions?: string | null;
  isActive: boolean;
  showFileUpload?: boolean | null;
  requiresFileUpload?: boolean | null;
  icon?: any;
  iconName?: string;
  color?: string;
  orderButtonText?: string;
  displayOrder?: number;
  options?: {
    name: string;
    price: number;
    autoDeliveryLink?: string;
    isActive?: boolean;
  }[];
  defaultData?: string;
  markupType?: 'flat' | 'percentage' | null;
  markupValue?: number | null;
  isDriveLinkMode?: boolean | null;
  autoDeliveryLink?: string | null;
  providerServiceId?: string | null;
  demoUrl?: string | null;
  demoFileType?: 'image' | 'pdf' | null;
}

export interface GlobalSettings {
  premiumUnlockFee: number;
  isPremiumFeatureActive: boolean;
  isServiceManagementActive: boolean;
  isPremiumFreeForEveryone?: boolean;
  bkashNumber?: string;
  nagadNumber?: string;
  rocketNumber?: string;
  minRechargeAmount?: number;
  whatsappGroupLink?: string;
  whatsappSupportNumber?: string;
  smsGatewayToken?: string;
  adminPhoneNumber?: string;
  porichoyApiKey?: string;
  enkimaaApiKey?: string;
  isAutoSignApiActive?: boolean;
  autoSignApiKey?: string;
  isInfoVerifyApiActive?: boolean;
  infoVerifyApiKey?: string;
  infoVerifyApiUrl?: string;
  isServerCopyApiActive?: boolean;
  serverCopyApiKey?: string;
  serverCopyApiUrl?: string;
  isAutoNidApiActive?: boolean;
  autoNidApiKey?: string;
  autoNidApiUrl?: string;
  isAutoSignMaintenance?: boolean;
  isInfoVerifyMaintenance?: boolean;
  isServerCopyMaintenance?: boolean;
  isAutoNidMaintenance?: boolean;
  isApiResellingActive?: boolean;
  providerApiUrl?: string;
  providerApiKey?: string;
  markupType?: 'flat' | 'percentage' | null;
  markupValue?: number | null;
  isSmartCardApiActive?: boolean;
  isNicknameApiActive?: boolean;
  isVaccineCardApiActive?: boolean;
  isPscVectorApiActive?: boolean;

  // Notification Settings
  telegramBotToken?: string;
  telegramChatId?: string;
  whatsappNotifyNumber?: string; // For automated WhatsApp notifications via API
  isSmsNotifyActive?: boolean;
  isTelegramNotifyActive?: boolean;
  isWhatsappNotifyActive?: boolean;
  approvalCustomMessage?: string;

  // Token Based API Settings
  isAutoSignTokenBased?: boolean;
  autoSignTokenUrl?: string;
  isInfoVerifyTokenBased?: boolean;
  infoVerifyTokenUrl?: string;
  isServerCopyTokenBased?: boolean;
  serverCopyTokenUrl?: string;
  isAutoNidTokenBased?: boolean;
  autoNidTokenUrl?: string;
  isSmartVoterApiActive?: boolean;
  smartVoterApiKey?: string;
  isSmartVoterTokenBased?: boolean;
  smartVoterTokenUrl?: string;
  isVoterListApiActive?: boolean;
  voterListApiKey?: string;
  voterListApiUrl?: string;
  isVoterListTokenBased?: boolean;
  voterListTokenUrl?: string;
  isVoterListMaintenance?: boolean;
  isTinCertApiActive?: boolean;
  tinCertApiKey?: string;
  tinCertApiUrl?: string;
  isTinCertTokenBased?: boolean;
  tinCertTokenUrl?: string;
  isTinCertMaintenance?: boolean;
  isNidPassSetApiActive?: boolean;
  nidPassSetApiKey?: string;
  nidPassSetApiUrl?: string;
  isNidPassSetTokenBased?: boolean;
  nidPassSetTokenUrl?: string;
  isNidPassSetMaintenance?: boolean;
  isNidVerifyApiActive?: boolean;
  nidVerifyApiKey?: string;
  nidVerifyApiUrl?: string;
  isNidVerifyTokenBased?: boolean;
  nidVerifyTokenUrl?: string;
  isNidVerifyMaintenance?: boolean;
  isNidToTinApiActive?: boolean;
  nidToTinApiKey?: string;
  nidToTinApiUrl?: string;
  isNidToTinTokenBased?: boolean;
  nidToTinTokenUrl?: string;
  isNidToTinMaintenance?: boolean;
  isNagadPinResetApiActive?: boolean;
  nagadPinResetApiKey?: string;
  nagadPinResetApiUrl?: string;
  isNagadPinResetTokenBased?: boolean;
  nagadPinResetTokenUrl?: string;
  isNagadPinResetMaintenance?: boolean;
  marqueeText?: string;
  categories?: string[];
  apkLink?: string;
  siteName?: string;
  siteDescription?: string;
  logoUrl?: string;
  blacklistedNumbers?: string[];
  blockGovtSeries?: boolean;

  // Provider Rate Monitor & Loss Protection (Rate Guard)
  isRateGuardActive?: boolean;
  isAutoPauseOnLoss?: boolean;
  isRateAlertAudioEnabled?: boolean;
  minProfitMargin?: number;
  providerCatalogUrl?: string;
  providerRateConfigs?: Record<string, ProviderRateConfig>;
  rateAlerts?: RateAlert[];
  lastRateCheckAt?: string;
}

export interface ProviderRateConfig {
  serviceId: number;
  serviceLabel: string;
  endpointSlug: string;
  expectedCost: number;
  lastSeenCost?: number;
  lastCheckedAt?: string;
}

export interface RateAlert {
  id: string;
  serviceId: number;
  serviceLabel: string;
  endpointSlug?: string;
  previousCost: number;
  newCost: number;
  sellingPrice: number;
  reason: 'rate_increased' | 'loss_risk' | 'low_margin' | 'provider_balance_low';
  message: string;
  source: 'catalog_check' | 'live_api_response' | 'price_audit';
  autoPaused?: boolean;
  acknowledged?: boolean;
  createdAt: string;
}

export interface TrashItem {
  id: string;
  type: 'user' | 'order' | 'product';
  data: any;
  deletedAt: Timestamp;
}
