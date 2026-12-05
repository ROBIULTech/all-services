import React, { useState, useEffect, useRef } from 'react';
import { 
  LayoutDashboard, 
  History, 
  Wallet, 
  Search, 
  Bell, 
  LogOut, 
  ChevronRight, 
  ChevronLeft,
  Zap, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle,
  Package,
  Plus,
  X,
  Trash2,
  CheckCircle,
  Copy,
  ExternalLink,
  Download,
  Eye,
  EyeOff,
  Settings,
  LogIn,
  Crown,
  Lock,
  Printer,
  FileText,
  FileSearch,
  ShoppingCart,
  Server,
  PhoneCall,
  Upload,
  Info,
  Tag,
  ShieldCheck,
  Edit3,
  LayoutGrid,
  Smartphone,
  CreditCard,
  UserCheck,
  Paperclip,
  MapPin,
  Globe,
  Fingerprint,
  Landmark,
  Briefcase,
  GraduationCap,
  Heart,
  HelpCircle,
  Mail,
  Phone,
  HeadphonesIcon,
  Loader2,
  Home,
  Megaphone,
  Sun,
  Moon,
  CloudDownload,
  Play,
  Key,
  Send
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, compressImageAsBase64, downloadFile, getExtensionFromUrl, getExtensionFromMime, extractGoogleDriveId, downloadBase64 } from '../lib/utils';
import { uploadFile } from '../lib/uploadHelper';
import { UserProfile, Order, Product, GlobalSettings, RateAlert } from '../types';
import {
  getMergedProviderRateConfigs,
  getConfiguredEndpointSlugForService,
  getEffectiveSellingPrice,
  dispatchRateSignalNotifications,
  mergeRateAlerts
} from '../utils/rateGuard';
import { auth, signOut, db, collection, addDoc, serverTimestamp, query, where, onSnapshot, Timestamp, doc, getDoc, setDoc, updateDoc, deleteDoc, orderBy, limit, storage, getDocs } from '../firebase';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import axios from 'axios';

import { Logo } from './Logo';
import { NidCardPreview, NidCardData, extractNidDataFromOrder, downloadNidCardPdf } from './NidCardPreview';
import { TinCertificatePreview, TinCertificateData, extractTinDataFromOrder, downloadTinCertificatePdf } from './TinCertificatePreview';
import { ServerCopyPreview, ServerCopyData, extractServerCopyDataFromOrder, downloadServerCopyPdf } from './ServerCopyPreview';

const parseOrderDate = (val: any): Date | null => {
  if (!val) return null;
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d : null;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return !isNaN(d.getTime()) ? d : null;
  }
  if (typeof val?._seconds === 'number') {
    const d = new Date(val._seconds * 1000);
    return !isNaN(d.getTime()) ? d : null;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return !isNaN(d.getTime()) ? d : null;
  }
  return null;
};

const stripLargeStrings = (value: any, depth = 0): any => {
  if (depth > 5 || value == null) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:') || value.length > 2500) {
      return `[Attachment omitted: ${value.length} chars]`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => stripLargeStrings(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = stripLargeStrings(v, depth + 1);
    }
    return out;
  }
  return value;
};

const persistCachedUserOrders = (uid: string | undefined, list: Order[]) => {
  if (!uid) return;
  const key = `cached_user_orders_${uid}`;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    try {
      const compact = list.slice(0, 30).map((order, idx) => {
        const next: any = { ...order };
        if (idx >= 3) {
          if (typeof next.resultFile === 'string' && next.resultFile.startsWith('data:') && next.resultFile.length > 50000) {
            next.resultFile = '';
          }
          if (typeof next.data === 'string' && next.data.length > 8000) {
            next.data = next.data.slice(0, 2000) + '\n...';
          }
        }
        return next;
      });
      localStorage.setItem(key, JSON.stringify(compact));
    } catch (_) {}
  }
};

interface UserPanelProps {
  userProfile: UserProfile;
  setUserProfile?: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  products: Product[];
  globalSettings?: GlobalSettings;
  onOrderPlaced: (order: any) => void;
  onSignOut: () => void;
  updateUserProfile?: (displayName: string, photoURL: string, whatsapp: string, password?: string) => Promise<void>;
  isSidebarOpen?: boolean;
  setIsSidebarOpen?: (value: boolean) => void;
  isDarkMode: boolean;
  toggleDarkMode: () => void;
}

const UserPanel: React.FC<UserPanelProps & { isAdmin?: boolean; onBackToAdmin?: () => void }> = ({ 
  userProfile, 
  setUserProfile,
  products, 
  globalSettings,
  onOrderPlaced, 
  onSignOut,
  updateUserProfile,
  isAdmin,
  onBackToAdmin,
  isSidebarOpen: propIsSidebarOpen,
  setIsSidebarOpen: propSetIsSidebarOpen,
  isDarkMode,
  toggleDarkMode
}) => {
  const [localIsSidebarOpen, setLocalIsSidebarOpen] = useState(true);
  const isSidebarOpen = propIsSidebarOpen !== undefined ? propIsSidebarOpen : localIsSidebarOpen;
  const setIsSidebarOpen = propSetIsSidebarOpen !== undefined ? propSetIsSidebarOpen : setLocalIsSidebarOpen;
  const [activeTab, setActiveTab] = useState<'dashboard' | 'services' | 'history' | 'settings' | 'premium' | 'rejected' | 'completed-orders' | 'premium-orders'>('dashboard');
  const [showCompletedOrdersPicker, setShowCompletedOrdersPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      if (userProfile?.uid) {
        const cached = localStorage.getItem(`cached_user_orders_${userProfile.uid}`);
        if (cached) return JSON.parse(cached);
      }
    } catch (_) {}
    return [];
  });
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<{name: string, price: number, autoDeliveryLink?: string}[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [orderData, setOrderData] = useState('');
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [successLink, setSuccessLink] = useState<string | null>(null);
  const [lastCompletedOrder, setLastCompletedOrder] = useState<Order | null>(null);
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [rechargeStep, setRechargeStep] = useState<1 | 2 | 3>(1);
  const [rechargeMethod, setRechargeMethod] = useState<{id: string, name: string, color: string, logo: string, number?: string} | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [rechargeData, setRechargeData] = useState({ amount: '', senderNumber: '', trxID: '' });
  const [orderFiles, setOrderFiles] = useState<string[]>([]);
  const [isFileUploading, setIsFileUploading] = useState(false);
  const [uploadProgressMsg, setUploadProgressMsg] = useState('');
  const [profileForm, setProfileForm] = useState({ 
    displayName: userProfile?.displayName || '', 
    photoURL: userProfile?.photoURL || '',
    whatsapp: userProfile?.whatsapp || '',
    password: userProfile?.password || ''
  });
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loginHistory, setLoginHistory] = useState<any[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [downloadingOrderId, setDownloadingOrderId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    order: Order;
    url: string;
    title: string;
    isOneTime: boolean;
    isImage: boolean;
    nidData?: NidCardData | null;
    tinData?: TinCertificateData | null;
    serverCopyData?: ServerCopyData | null;
    autoDownload?: boolean;
  } | null>(null);

  const [isEditingNidAddress, setIsEditingNidAddress] = useState(false);
  const [nidAddressInput, setNidAddressInput] = useState('');
  const [isSavingNidAddress, setIsSavingNidAddress] = useState(false);

  const themeColors = [
    { name: 'Blue', color: '#2563eb' },
    { name: 'Purple', color: '#9333ea' },
    { name: 'Sky', color: '#0ea5e9' },
    { name: 'Emerald', color: '#10b981' },
    { name: 'Orange', color: '#f97316' },
    { name: 'Red', color: '#ef4444' },
  ];

  const [selectedThemeColor, setSelectedThemeColor] = useState(userProfile.themeColor || '#10b981');
  const [customColor, setCustomColor] = useState(userProfile.themeColor || '#10b981');

  const fetchedHistoryUidRef = useRef<string>('');
  const lastOrdersFetchRef = useRef<{ uid: string; ts: number }>({ uid: '', ts: 0 });

  useEffect(() => {
    if (!userProfile?.uid || activeTab !== 'settings') return;
    if (fetchedHistoryUidRef.current === userProfile.uid) return;

    const fetchHistoryData = async () => {
      try {
        fetchedHistoryUidRef.current = userProfile.uid;
        // Fetch active sessions once when opening settings
        const sessionsQ = query(
          collection(db, 'sessions'), 
          where('uid', '==', userProfile.uid), 
          where('active', '==', true),
          limit(5)
        );
        const sessionsSnap = await getDocs(sessionsQ);
        const sessionsData = sessionsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setSessions(sessionsData);

        // Fetch login history once when opening settings
        const historyQ = query(
          collection(db, 'login_history'), 
          where('uid', '==', userProfile.uid),
          orderBy('timestamp', 'desc'),
          limit(10)
        );
        const historySnap = await getDocs(historyQ);
        const historyData = historySnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setLoginHistory(historyData);
      } catch (error: any) {
        if (!error.message?.includes('quota')) {
          console.error('History fetch error:', error);
        }
      }
    };

    fetchHistoryData();
  }, [userProfile?.uid, activeTab]);

  const handleUpdateThemeColor = async (color: string) => {
    try {
      const userRef = doc(db, 'users', userProfile.uid);
      await updateDoc(userRef, { themeColor: color });
      setSelectedThemeColor(color);
      document.documentElement.style.setProperty('--primary-color', color);
      alert('Theme color updated successfully!');
    } catch (error) {
      console.error('Error updating theme color:', error);
    }
  };

  const handleLogoutOtherSessions = async () => {
    // Current session ID would be needed. For now, let's assume we mark all others active=false
    try {
      const currentSessionId = localStorage.getItem('sessionId');
      for (const sess of sessions) {
        if (sess.id !== currentSessionId) {
          await updateDoc(doc(db, 'sessions', sess.id), { active: false });
        }
      }
      alert('Logout from other sessions successful!');
    } catch (error) {
      console.error('Error logging out from other sessions:', error);
    }
  };

  const handleLogoutAllSessions = async () => {
    try {
      for (const sess of sessions) {
        await updateDoc(doc(db, 'sessions', sess.id), { active: false });
      }
      onSignOut();
    } catch (error) {
      console.error('Error logging out from all sessions:', error);
    }
  };

  const avatars = [
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Felix',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Aneka',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Milo',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Luna',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Oliver',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Sophie',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Jack',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Lily'
  ];

  // Premium Services State
  const [autoSignNid, setAutoSignNid] = useState('');
  const [infoCategory, setInfoCategory] = useState('Biometric Checker');
  const [infoNumber, setInfoNumber] = useState('');
  const [infoPhone, setInfoPhone] = useState('');
  const [infoDob, setInfoDob] = useState('');
  const [serverCopyNid, setServerCopyNid] = useState('');
  const [photoNid, setPhotoNid] = useState('');
  const [photoDob, setPhotoDob] = useState('');
  const [autoNidNumber, setAutoNidNumber] = useState('');
  const [autoNidDob, setAutoNidDob] = useState('');
  const [voterAreaInput, setVoterAreaInput] = useState('');
  const [tinCertInput, setTinCertInput] = useState('');
  const [nidPassNid, setNidPassNid] = useState('');
  const [nidPassDob, setNidPassDob] = useState('');
  const [nidPassToken, setNidPassToken] = useState('');
  const [nidVerifyNumber, setNidVerifyNumber] = useState('');
  const [nidVerifyDob, setNidVerifyDob] = useState('');
  const [nidToTinNid, setNidToTinNid] = useState('');
  const [nidToTinDob, setNidToTinDob] = useState('');
  const [nagadPinResetMobile, setNagadPinResetMobile] = useState('');
  const [smartVoterModalOpen, setSmartVoterModalOpen] = useState(false);
  const [smartVoterData, setSmartVoterData] = useState({
    division: '', district: '', seat: '', upazila: '', union: '', center: '',
    name: '', fatherName: '', motherName: '', dob: ''
  });

  const sentRateSignalsRef = useRef<Set<string>>(new Set());

  const handleProviderRateSignal = async (serviceId: number, resultPayload: any) => {
    try {
      if (!resultPayload || globalSettings?.isRateGuardActive === false) return;
      const meta = resultPayload?.data?._providerMeta || resultPayload?._providerMeta || {};
      const detectedCost =
        typeof meta?.detectedCost === 'number' && Number.isFinite(meta.detectedCost)
          ? meta.detectedCost
          : undefined;
      const detectedBalance =
        typeof meta?.detectedBalance === 'number' && Number.isFinite(meta.detectedBalance)
          ? meta.detectedBalance
          : undefined;
      const errText = String(resultPayload?.error || '');
      const isLowBal = Boolean(
        resultPayload?.isProviderBalanceLow ||
        meta?.isProviderBalanceLow ||
        /insufficient|low balance|no balance|recharge|credit|ব্যালেন্স|টাকা নেই/i.test(errText)
      );
      if (detectedCost === undefined && !isLowBal) return;

      const mergedConfigs = getMergedProviderRateConfigs(globalSettings);
      const prod = products.find((p) => Number(p.id) === Number(serviceId));
      const cfg = mergedConfigs[String(serviceId)] || {
        serviceId,
        serviceLabel: prod?.titleBn || `Service #${serviceId}`,
        endpointSlug: getConfiguredEndpointSlugForService(serviceId, globalSettings, `/api/service/${serviceId}`),
        expectedCost: 0
      };
      const sellingPrice = getEffectiveSellingPrice(prod);
      const minProfitMargin = Math.max(0, Number(globalSettings?.minProfitMargin || 0));
      const nowIso = new Date().toISOString();
      const newAlerts: RateAlert[] = [];
      const nextConfigs = { ...mergedConfigs };

      if (detectedCost !== undefined) {
        nextConfigs[String(serviceId)] = {
          ...cfg,
          lastSeenCost: detectedCost,
          lastCheckedAt: nowIso
        };
        const isCostIncreased = cfg.expectedCost > 0 && detectedCost > cfg.expectedCost;
        const isLossRisk = sellingPrice > 0 && detectedCost >= sellingPrice;
        const isLowMargin = sellingPrice > 0 && !isLossRisk && (sellingPrice - detectedCost) < minProfitMargin;

        if (isCostIncreased || isLossRisk || isLowMargin) {
          let autoPausedNow = false;
          if (isLossRisk && globalSettings?.isAutoPauseOnLoss && prod?.isActive) {
            autoPausedNow = true;
            try {
              const { icon: _ignoreIcon, ...restProd } = prod;
              await setDoc(doc(db, 'products', String(serviceId)), { ...restProd, isActive: false }, { merge: true });
            } catch (pauseErr) {
              console.error('Failed to auto-pause service on loss:', pauseErr);
            }
          }
          const reason: RateAlert['reason'] = isLossRisk
            ? 'loss_risk'
            : isCostIncreased
              ? 'rate_increased'
              : 'low_margin';
          const msg = isLossRisk
            ? `লাইভ API রেসপন্সে খরচ ৳${detectedCost} পাওয়া গেছে, যা বিক্রয়মূল্য ৳${sellingPrice}-এর সমান বা বেশি!${autoPausedNow ? ' (অটো-পজ করা হয়েছে)' : ''}`
            : isCostIncreased
              ? `প্রোভাইডার API রেট ৳${cfg.expectedCost} থেকে বেড়ে ৳${detectedCost} হয়েছে (বিক্রয়মূল্য ৳${sellingPrice})।`
              : `প্রোভাইডার খরচ ৳${detectedCost} হওয়ায় প্রফিট ৳${(sellingPrice - detectedCost).toFixed(2)} নির্ধারিত মার্জিন (৳${minProfitMargin}) থেকে কমে গেছে।`;
          newAlerts.push({
            id: `live_${serviceId}_${reason}_${detectedCost}`,
            serviceId,
            serviceLabel: cfg.serviceLabel,
            endpointSlug: cfg.endpointSlug,
            previousCost: cfg.expectedCost,
            newCost: detectedCost,
            sellingPrice,
            reason,
            message: msg,
            source: 'live_api_response',
            autoPaused: autoPausedNow,
            acknowledged: false,
            createdAt: nowIso
          });
        }
      }

      if (isLowBal) {
        newAlerts.push({
          id: `live_${serviceId}_provider_balance_low`,
          serviceId,
          serviceLabel: cfg.serviceLabel,
          endpointSlug: cfg.endpointSlug,
          previousCost: cfg.expectedCost,
          newCost: detectedCost ?? cfg.expectedCost,
          sellingPrice,
          reason: 'provider_balance_low',
          message:
            detectedBalance !== undefined
              ? `প্রোভাইডার API ব্যালেন্স কম (অবশিষ্ট ৳${detectedBalance})! সার্ভিস চালু রাখতে রিচার্জ করুন।`
              : `প্রোভাইডার API থেকে ব্যালেন্স শেষ বা কম থাকার বার্তা এসেছে (${errText || 'Low Balance'})!`,
          source: 'live_api_response',
          autoPaused: false,
          acknowledged: false,
          createdAt: nowIso
        });
      }

      if (detectedCost !== undefined || newAlerts.length > 0) {
        const settingsUpdates: Record<string, any> = {
          providerRateConfigs: nextConfigs,
          lastRateCheckAt: nowIso
        };
        if (newAlerts.length > 0) {
          settingsUpdates.rateAlerts = mergeRateAlerts(globalSettings?.rateAlerts, newAlerts);
        }
        try {
          await updateDoc(doc(db, 'settings', 'general'), settingsUpdates);
        } catch (err) {
          console.error('Failed to persist live rate signal:', err);
        }
      }

      if (newAlerts.length > 0) {
        const sigKey = newAlerts.map((a) => `${a.id}:${a.newCost}`).join('|');
        if (!sentRateSignalsRef.current.has(sigKey)) {
          sentRateSignalsRef.current.add(sigKey);
          const summaryLines = newAlerts.map((a) => `• ${a.serviceLabel}: ${a.message}`).join('\n');
          dispatchRateSignalNotifications(
            globalSettings,
            'লাইভ API রেট/ব্যালেন্স সিগনাল',
            summaryLines
          ).catch(() => {});
        }
      }
    } catch (err) {
      console.error('Rate signal monitor error:', err);
    }
  };

  const getSafeUserApiErrorMessage = (resultPayload: any): string => {
    const rawErr = String(resultPayload?.error || '').trim();
    const isLowProviderBal = Boolean(
      resultPayload?.isProviderBalanceLow ||
      resultPayload?.data?._providerMeta?.isProviderBalanceLow ||
      resultPayload?._providerMeta?.isProviderBalanceLow ||
      /insufficient|low balance|no balance|recharge|credit|not enough fund|ব্যালেন্স|টাকা নেই|অপর্যাপ্ত/i.test(rawErr)
    );
    if (isLowProviderBal) {
      return 'সার্ভারটি সাময়িকভাবে ব্যস্ত বা মেইনটেন্যান্সে আছে। দয়া করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা অ্যাডমিনের সাথে যোগাযোগ করুন।';
    }
    return `API Error: ${rawErr || 'Unknown error'}`;
  };

  const sendAdminNotifications = async (message: string) => {
    // 1. Send SMS (Existing)
    try {
      await axios.post('/api/send-sms', { 
        message,
        token: globalSettings?.smsGatewayToken,
        adminPhone: globalSettings?.adminPhoneNumber,
        isSmsNotifyActive: globalSettings?.isSmsNotifyActive
      });
    } catch (error: any) {
      console.error('Failed to send admin SMS:', error.message || error);
    }

    // 2. Send Telegram Notification
    if (globalSettings?.isTelegramNotifyActive && globalSettings?.telegramBotToken && globalSettings?.telegramChatId) {
      try {
        const telegramUrl = `https://api.telegram.org/bot${globalSettings.telegramBotToken}/sendMessage`;
        await axios.post(telegramUrl, {
          chat_id: globalSettings.telegramChatId,
          text: `🔔 *New Order Notification*\n\n${message}`,
          parse_mode: 'Markdown'
        });
      } catch (error: any) {
        console.error('Failed to send Telegram notification:', error.message || error);
      }
    }

    // 3. Send WhatsApp Notification (Generic API approach)
    if (globalSettings?.isWhatsappNotifyActive && globalSettings?.whatsappNotifyNumber) {
      try {
        // This is a generic placeholder. Real implementation depends on the SMS/WA Gateway provider.
        // Usually, the same SMS gateway supports WhatsApp via a specific parameter.
        await axios.post('/api/send-sms', { 
          message: `*New Order Notification*\n\n${message}`,
          token: globalSettings?.smsGatewayToken,
          adminPhone: globalSettings?.whatsappNotifyNumber,
          isWhatsapp: true // Example flag for gateway
        });
      } catch (error: any) {
        console.error('Failed to send WhatsApp notification:', error.message || error);
      }
    }
  };

  const handleUnlockPremium = async () => {
    const fee = globalSettings?.premiumUnlockFee || 500;
    if (userProfile.balance < fee) {
      alert(`Insufficient balance to unlock premium services. Please recharge ৳${fee}.`);
      return;
    }

    setIsUnlocking(true);
    try {
      const userRef = doc(db, 'users', userProfile.uid);
      await setDoc(userRef, { 
        balance: Number(userProfile.balance) - Number(fee),
        isPremium: true
      }, { merge: true });
      
      // Optimistic update
      if (setUserProfile) {
        setUserProfile(prev => prev ? { ...prev, balance: Number(prev.balance) - Number(fee), isPremium: true } : prev);
      }
      
      alert('Premium Services Unlocked Successfully!');
    } catch (error) {
      console.error('Error unlocking premium:', error);
      alert('Failed to unlock premium services. Please try again.');
    } finally {
      setIsUnlocking(false);
    }
  };

  useEffect(() => {
    if (showSuccess && !successLink) {
      const timer = setTimeout(() => setShowSuccess(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [showSuccess, successLink]);

  useEffect(() => {
    setQuantity(1);
    if (selectedProduct && selectedProduct.options) {
      const activeOptions = selectedProduct.options.filter(opt => opt.isActive !== false);
      if (activeOptions.length > 0) {
        setSelectedOptions([activeOptions[0]]);
      } else {
        setSelectedOptions([]);
      }
    } else {
      setSelectedOptions([]);
    }

    // Set default text based on product ID or defaultData
    if (selectedProduct?.defaultData && selectedProduct.defaultData.trim() !== '') {
      setOrderData(selectedProduct.defaultData);
    } else if (selectedProduct?.id === 13) {
      setOrderData(`স্মার্ট কার্ড তথ্য প্রদান করুন:
Name:
NID:
DOB:
আপনার হোয়াটসঅ্যাপ নাম্বার:

সুন্দরবন কুরিয়ার ঠিকানা:
কুরিয়ার ঠিকানা দিন
Received নাম:
Received নাম্বার:
জেলা:
থানা:
ইউনিয়ন:`);
    } else if (selectedProduct?.id === 8) {
      setOrderData(`কললিস্ট এর কাজের ফরমেট* ↩️
✅ তার এক কপি ছবি

⚠️নামঃ
⚠️পিতার নাম:
⚠️মাতার নামঃ 
⚠️গ্রামঃ
⚠️ইউনিয়নঃ 
⚠️উপ উপজেলাঃ 
⚠️জেলাঃ
⚠️বিভাগঃ
⚠️কত সালে ভোটার হয়েছেঃ
⚠️জন্ম নিবন্ধন নাম্বার -(যদি থাকে) 
*🚫সাথে ভোটার হওয়া ১জনের আইডিঃ* যদি থাকে`);
    } else if (selectedProduct?.id === 11) {
      setOrderData(`*নাম ঠিকানা* এর- কাজের ফরমেট* ↩️
✅ তার এক কপি ছবি

⚠️নামঃ
⚠️স্বামী / স্ত্রীর নাম:
⚠️স্বামী / স্ত্রীর এন আইডি:
⚠️পিতার নাম:
⚠️পিতার এন আইডি:
⚠️মাতার নামঃ 
⚠️মাতার এন আইডি:

⚠️গ্রামঃ
⚠️ওয়ার্ডঃ 
⚠️ইউনিয়নঃ 
⚠️উপ উপজেলাঃ 
⚠️জেলাঃ
⚠️বিভাগঃ
⚠️কত সালে ভোটার হয়েছেঃ
⚠️জন্ম নিবন্ধন নাম্বার -(যদি থাকে) 
*🚫সাথে ভোটার হওয়া ১জনের আইডিঃ* যদি থাকে`);
    } else if (selectedProduct?.id === 7) {
      setOrderData(`📝 *ব্যক্তিগত তথ্য ফরম*  
━━━━━━━━━━
+8801811152997
এই নাম্বার এ এনআইডি গুলো সাবমিট করবেন,, 
━━━━━━━━━━

*🔹 নাম (বাংলা):*  
*🔹 Name (English):*

*🔹 পিতার নাম (বাংলা):*  
*🔹 Father's Name:*

*🔹 মাতার নাম (বাংলা):*  
*🔹 Mother's Name:*

*🔹 জন্মতারিখ:*  
*🔹 Date of Birth:*

*🔹 লিঙ্গ:*  
*🔹 সন্তানক্রমে:*  
*🔹 মোবাইল নম্বর:*

*🔹 ঠিকানা (বাংলা):*  
*🔹 ঠিকানা (English):*

*🔹 পিতার জন্মনিবন্ধন নম্বর:*  
*🔹 পিতার NID:*  
*🔹 পিতার জন্মতারিখ:*

*🔹 মাতার জন্মনিবন্ধন নম্বর:*  
*🔹 মাতার NID:*  
*🔹 মাতার জন্মতারিখ:*`);
    } else if (selectedProduct?.id === 16) {
      setOrderData(`*প্রতিবন্ধী সুবর্ণ নাগরিক কার্ড♿*

━━━━━━━━━━
নাম্বার এ ছবি আর সাইন গুলো সাবমিট করবেন,,
━━━━━━━━━━

NID/Birth certificate number:
Date of birth:

NAME ENGLISH:
নাম বাংলা:
MOTHER NAME:
মাতার নামঃ
FATHER NAME:
পিতার নামঃ 

গ্রামঃ 
ইউনিয়নঃ
উপজেলাঃ
জেলাঃ 
VILLAGE:
UNION:
UPAZILA:
DISTRICT:

*👉ঠিকানা বাংলা ইংলিশ লিখে দিবেন, ইংলিশ সব গুলো বড়ো হাতের লিখে দিবেন।*

Blood Group:
Mobile-
➡️ প্রতিবন্ধীতার ধরন: 


*ব্যক্তির ছবি, সিগনেচার স্ক্যান করে দিবেন*`);
    } else if (selectedProduct?.id === 27) {
      setOrderData(`টিন সার্টিফিকেট বাতিল এর কাজের ফরমেট:
⚠️ টিন নম্বর:
⚠️ এনআইডি নম্বর:
⚠️ জন্ম তারিখ:
⚠️ বাতিল করার কারণ:`);
    } else {
      setOrderData('');
    }
    setOrderFiles([]);
  }, [selectedProduct]);

  const calculatePrice = (basePrice: number, product?: Product) => {
    // Return basePrice directly as requested by user to prevent automatic price changes
    // without admin's explicit action on the product itself.
    return basePrice;
  };

  const currentPrice = Object.keys(selectedProduct || {}).length ? calculatePrice(selectedOptions.length > 0 ? selectedOptions.reduce((sum, opt) => sum + opt.price, 0) : (selectedProduct?.price || 0), selectedProduct || undefined) * quantity : 0;
  const premiumProductIds = products.filter(p => p.category === 'PREMIUM').map(p => p.id);
  const isPremium = (order: Order) => premiumProductIds.includes(order.serviceId) || [101, 102, 103, 104, 105, 111, 112, 113, 114, 115, 116].includes(order.serviceId);

  useEffect(() => {
    if (!userProfile?.uid) return;
    
    const fetchOrdersData = async () => {
      // Only fetch orders if we are on a tab that displays them
      const orderTabs = ['dashboard', 'history', 'rejected', 'completed-orders', 'premium-orders', 'premium'];
      if (!orderTabs.includes(activeTab)) {
        return;
      }

      // Skip repeated Firestore reads when switching tabs within 60 seconds
      const now = Date.now();
      const storedTs = Number(localStorage.getItem(`cached_user_orders_ts_${userProfile.uid}`) || '0');
      const lastTs = Math.max(
        lastOrdersFetchRef.current.uid === userProfile.uid ? lastOrdersFetchRef.current.ts : 0,
        storedTs
      );
      const hasCachedOrders = orders.length > 0 || localStorage.getItem(`cached_user_orders_${userProfile.uid}`) !== null;
      if (hasCachedOrders && now - lastTs < 60000) {
        return;
      }

      lastOrdersFetchRef.current = { uid: userProfile.uid, ts: now };

      try {
        // Fetch active orders once
        const qOrders = query(
          collection(db, 'orders'),
          where('uid', '==', userProfile.uid),
          orderBy('createdAt', 'desc'),
          limit(30)
        );
        const ordersSnap = await getDocs(qOrders);
        const activeOrders = ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Order));

        // Fetch trashed orders once
        const qTrash = query(
          collection(db, 'trash'),
          where('type', '==', 'order'),
          where('data.uid', '==', userProfile.uid),
          orderBy('deletedAt', 'desc'),
          limit(10)
        );
        const trashSnap = await getDocs(qTrash);
        const trashedOrders = trashSnap.docs.map(doc => {
          const trashData = doc.data();
          return { id: doc.id, ...(trashData.data || {}) } as Order;
        });

        // Combine and sort
        const combinedMap = new Map<string, Order>();
        activeOrders.forEach(o => combinedMap.set(o.id, o));
        trashedOrders.forEach(o => {
          if (!combinedMap.has(o.id)) combinedMap.set(o.id, o);
        });

        const combined = Array.from(combinedMap.values());
        combined.sort((a, b) => {
          const dateA = parseOrderDate(a.createdAt)?.getTime() || 0;
          const dateB = parseOrderDate(b.createdAt)?.getTime() || 0;
          return dateB - dateA;
        });

        try {
          localStorage.setItem(`cached_user_orders_ts_${userProfile.uid}`, String(Date.now()));
        } catch (_) {}

        setOrders(prev => {
          const mergedMap = new Map<string, Order>();
          combined.forEach(o => { if (o.id) mergedMap.set(o.id, o); });
          prev.forEach(o => { if (o.id && !mergedMap.has(o.id)) mergedMap.set(o.id, o); });
          const merged = Array.from(mergedMap.values()).sort((a, b) => {
            const dateA = parseOrderDate(a.createdAt)?.getTime() || 0;
            const dateB = parseOrderDate(b.createdAt)?.getTime() || 0;
            return dateB - dateA;
          });
          persistCachedUserOrders(userProfile?.uid, merged);
          return merged;
        });
      } catch (error: any) {
        const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
        if (isQuota) {
          console.warn('Orders fetch quota notice. Loading cached user orders.');
          try {
            if (userProfile?.uid) {
              const cached = localStorage.getItem(`cached_user_orders_${userProfile.uid}`);
              if (cached) {
                const parsedCached: Order[] = JSON.parse(cached);
                setOrders(prev => {
                  const mergedMap = new Map<string, Order>();
                  prev.forEach(o => { if (o.id) mergedMap.set(o.id, o); });
                  parsedCached.forEach(o => { if (o.id && !mergedMap.has(o.id)) mergedMap.set(o.id, o); });
                  return Array.from(mergedMap.values()).sort((a, b) => {
                    const dateA = parseOrderDate(a.createdAt)?.getTime() || 0;
                    const dateB = parseOrderDate(b.createdAt)?.getTime() || 0;
                    return dateB - dateA;
                  });
                });
              }
            }
          } catch (_) {}
        } else {
          console.error('Orders manual fetch error:', error);
        }
      }
    };

    fetchOrdersData();
  }, [userProfile?.uid, activeTab]);

  const handlePlacePremiumOrder = async (
    productId: number,
    data: string,
    autoResult?: { resultFile?: string; successLink?: string; status?: 'completed' | 'pending' }
  ) => {
    const product = products.find(p => Number(p.id) === Number(productId));
    if (!product || !userProfile) return;

    const price = calculatePrice(product.price, product);

    if (userProfile.balance < price) {
      alert('Insufficient balance. Please contact admin to recharge.');
      return;
    }

    setIsPlacingOrder(true);
    const isInstantCompleted = autoResult?.status === 'completed' && Boolean(autoResult.resultFile || autoResult.successLink);
    const nowTs = Timestamp.now();
    const safeOrderData = typeof data === 'string' && data.length > 150000 ? `${data.slice(0, 8000)}\n...[Truncated]` : data;
    const isOversizedResultFile = typeof autoResult?.resultFile === 'string' && autoResult.resultFile.length > 850000;

    const buildLocalOrder = (orderId: string): Order => {
      const ord: Record<string, any> = {
        id: orderId,
        uid: userProfile.uid,
        userEmail: userProfile.email,
        serviceId: product.id,
        serviceTitle: product.titleBn,
        status: isInstantCompleted ? 'completed' : 'pending',
        data: safeOrderData,
        price: price,
        createdAt: nowTs
      };
      if (autoResult?.resultFile) ord.resultFile = autoResult.resultFile;
      if (autoResult?.successLink) ord.successLink = autoResult.successLink;
      if (isInstantCompleted) {
        ord.completedAt = nowTs;
        ord.adminNote = 'Auto-delivered via API';
      }
      return ord as Order;
    };

    try {
      const newOrder: Record<string, any> = {
        uid: userProfile.uid,
        userEmail: userProfile.email,
        serviceId: product.id,
        serviceTitle: product.titleBn,
        status: isInstantCompleted ? 'completed' : 'pending',
        data: safeOrderData,
        price: price,
        createdAt: serverTimestamp()
      };
      if (autoResult?.resultFile && !isOversizedResultFile) {
        newOrder.resultFile = autoResult.resultFile;
      }
      if (autoResult?.successLink) newOrder.successLink = autoResult.successLink;
      if (isInstantCompleted) {
        newOrder.completedAt = serverTimestamp();
        newOrder.adminNote = isOversizedResultFile ? 'Auto-delivered via API (Local PDF)' : 'Auto-delivered via API';
      }

      let orderId = `local_${Date.now()}`;
      try {
        const docRef = await addDoc(collection(db, 'orders'), newOrder);
        orderId = docRef.id;
      } catch (dbErr) {
        if (!isInstantCompleted) {
          throw dbErr;
        }
        console.warn('Firestore addDoc failed for instant API order; preserving locally:', dbErr);
      }

      const localOrder = buildLocalOrder(orderId);
      
      // API Reselling Forwarding
      if (globalSettings?.isApiResellingActive && globalSettings?.providerApiUrl && globalSettings?.providerApiKey) {
        try {
          await axios.post('/api/reseller/forward', {
            providerUrl: globalSettings.providerApiUrl,
            apiKey: globalSettings.providerApiKey,
            orderData: {
              ...newOrder,
              providerServiceId: product.providerServiceId
            }
          });
          console.log('Premium order forwarded to provider successfully');
        } catch (apiError) {
          console.error('Failed to forward premium order to provider:', apiError);
        }
      }

      // Send Notifications to Admin
      sendAdminNotifications(`New Premium Order! User: ${userProfile.email}, Service: ${product.titleBn}`);

      try {
        const userRef = doc(db, 'users', userProfile.uid);
        await setDoc(userRef, {
          balance: Number(userProfile.balance) - Number(price)
        }, { merge: true });
      } catch (balErr) {
        console.warn('Failed to persist user balance deduction to Firestore:', balErr);
      }
      
      // Optimistic update
      if (setUserProfile) {
        setUserProfile(prev => prev ? { ...prev, balance: Number(prev.balance) - Number(price) } : prev);
      }

      setDismissedCompletedServices(prev => prev.filter(id => id !== productId));
      setOrders(prev => {
        const next = [localOrder, ...prev.filter(o => o.id !== orderId)];
        persistCachedUserOrders(userProfile?.uid, next);
        return next;
      });
      if (isInstantCompleted) {
        setLastCompletedOrder(localOrder);
      } else {
        setLastCompletedOrder(null);
      }
      
      setShowSuccess(true);
      onOrderPlaced({ ...newOrder, id: orderId });
      return orderId;
    } catch (error) {
      console.error('Error placing premium order:', error);
      alert('Failed to place order. Please try again.');
      return false;
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (!window.confirm('Are you sure you want to delete this order from your history?')) return;
    try {
      await deleteDoc(doc(db, 'orders', orderId));
      await deleteDoc(doc(db, 'trash', orderId));
    } catch (error) {
      console.error('Failed to delete order', error);
      alert('Failed to delete order history.');
    }
  };

  const handleSecureDownload = async (order: Order, type: 'resultFile' | 'successLink' | 'view') => {
    if (!order || !order.id) return;

    try {
      const targetUrlRaw = (type === 'successLink' ? (order.successLink || order.resultFile) : (order.resultFile || order.successLink)) || '';
      const isActualPdf =
        targetUrlRaw.startsWith('data:application/pdf') ||
        /\.(pdf)(\?.*)?$/i.test(targetUrlRaw);

      const tinData = extractTinDataFromOrder(order);
      if (tinData && !isActualPdf) {
        setPreviewModal({
          order,
          url: '',
          title: order.serviceTitle || 'টিন সার্টিফিকেট (TIN)',
          isOneTime: false,
          isImage: false,
          nidData: null,
          tinData,
          serverCopyData: null,
          autoDownload: type !== 'view'
        });
        setDownloadingOrderId(null);
        return;
      }

      const serverCopyData = extractServerCopyDataFromOrder(order);
      if (serverCopyData && !isActualPdf) {
        setPreviewModal({
          order,
          url: '',
          title: order.serviceTitle || 'এনআইডি সার্ভার কপি',
          isOneTime: false,
          isImage: false,
          nidData: null,
          tinData: null,
          serverCopyData,
          autoDownload: type !== 'view'
        });
        setDownloadingOrderId(null);
        return;
      }

      const nidData = extractNidDataFromOrder(order);
      if (nidData && !isActualPdf) {
        setPreviewModal({
          order,
          url: '',
          title: order.serviceTitle || 'অটো এনআইডি কার্ড',
          isOneTime: false,
          isImage: false,
          nidData,
          tinData: null,
          serverCopyData: null,
          autoDownload: type !== 'view'
        });
        setDownloadingOrderId(null);
        return;
      }

      if (type === 'view') {
        const targetUrl = order.resultFile || order.successLink || '';
        const driveId = extractGoogleDriveId(targetUrl);
        const isBase64Img = Boolean(targetUrl.startsWith('data:image/') || targetUrl.match(/\.(jpeg|jpg|png|webp|gif)(\?.*)?$/i));
        
        // For Google Drive, use Google's official responsive embed player; otherwise use our secure stream endpoint
        let previewUrl = `/api/secure-preview/${order.id}?type=auto&url=${encodeURIComponent(targetUrl)}&title=${encodeURIComponent(order.serviceTitle || 'preview')}`;
        if (targetUrl.startsWith('data:')) {
          previewUrl = targetUrl;
        } else if (driveId) {
          previewUrl = `https://drive.google.com/file/d/${driveId}/preview`;
        }

        setPreviewModal({
          order,
          url: previewUrl,
          title: order.serviceTitle || 'ডকুমেন্ট প্রিভিউ',
          isOneTime: false,
          isImage: Boolean(isBase64Img),
          nidData: null,
          tinData: null,
          serverCopyData: null,
          autoDownload: false
        });
        return;
      }

      setDownloadingOrderId(order.id);

      const targetUrl = targetUrlRaw;
      if (!targetUrl) {
        alert('⚠️ ডাউনলোডের কোনো ফাইল বা লিংক পাওয়া যায়নি।');
        setDownloadingOrderId(null);
        return;
      }

      // Safe clean filename
      let safeTitle = (order.serviceTitle || 'document').replace(/[\\/:*?"<>|]/g, '_').trim();
      if (safeTitle.toLowerCase().startsWith('index')) {
        safeTitle = safeTitle.replace(/^index/i, 'document');
      }
      const orderSuffix = (order.id || '').replace(/[\\/:*?"<>|]/g, '_');

      // 1. If Data URL, download directly in-browser
      if (targetUrl.startsWith('data:')) {
        let ext = 'pdf';
        if (targetUrl.startsWith('data:image/jpeg') || targetUrl.startsWith('data:image/jpg')) ext = 'jpg';
        else if (targetUrl.startsWith('data:image/png')) ext = 'png';
        else if (targetUrl.startsWith('data:image/webp')) ext = 'webp';
        else if (targetUrl.startsWith('data:application/json')) ext = 'json';
        else if (targetUrl.startsWith('data:text/plain')) ext = 'txt';

        const finalName = `${safeTitle}_${orderSuffix}.${ext}`;
        downloadBase64(targetUrl, finalName);
        setDownloadingOrderId(null);
        return;
      }

      // 2. Determine probable extension based on title and URL
      let probableExt = 'pdf';
      const lowerUrl = targetUrl.toLowerCase();
      const lowerTitle = safeTitle.toLowerCase();
      if (lowerUrl.includes('.zip') || lowerTitle.includes('zip')) probableExt = 'zip';
      else if (lowerUrl.includes('.ai') || lowerTitle.includes('vector') || lowerTitle.includes('ai')) probableExt = 'ai';
      else if (lowerUrl.includes('.png') || lowerTitle.includes('png')) probableExt = 'png';
      else if (lowerUrl.includes('.jpg') || lowerUrl.includes('.jpeg') || lowerTitle.includes('jpg')) probableExt = 'jpg';

      const computedFilename = `${safeTitle}_${orderSuffix}.${probableExt}`;

      // Route all downloads (including Google Drive & external links) through our secure proxy
      // This sends Content-Disposition: attachment header with the exact filename, preventing Chrome from saving 'index'
      const downloadEndpoint = `/api/secure-download/${order.id}?type=${type}&url=${encodeURIComponent(targetUrl)}&title=${encodeURIComponent(safeTitle)}&ext=${probableExt}`;
      let fetchSuccess = false;

      try {
        const response = await fetch(downloadEndpoint);
        if (response.ok) {
          const contentType = response.headers.get('content-type') || '';
          if (!contentType.includes('text/html')) {
            const disposition = response.headers.get('content-disposition');
            let filename = computedFilename;
            if (disposition && disposition.includes('filename=')) {
              const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
              if (match && match[1]) {
                const parsed = decodeURIComponent(match[1].replace(/['"]/g, ''));
                if (parsed && !parsed.toLowerCase().startsWith('index')) {
                  filename = parsed;
                }
              }
            }

            const blob = await response.blob();
            const blobUrl = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000);
            fetchSuccess = true;
          }
        }
      } catch (_fetchErr) {
        console.warn('Fetch streaming error, attempting native download trigger:', _fetchErr);
      }

      if (fetchSuccess) {
        setDownloadingOrderId(null);
        return;
      }

      // 3. Fallback: If proxy failed (e.g. serverless deployment without /api/secure-download), download/open targetUrl directly
      if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
        const fallbackLink = document.createElement('a');
        fallbackLink.href = targetUrl;
        fallbackLink.target = '_blank';
        fallbackLink.rel = 'noopener noreferrer';
        fallbackLink.setAttribute('download', computedFilename);
        document.body.appendChild(fallbackLink);
        fallbackLink.click();
        document.body.removeChild(fallbackLink);
      } else {
        const nativeLink = document.createElement('a');
        nativeLink.href = downloadEndpoint;
        nativeLink.setAttribute('download', computedFilename);
        document.body.appendChild(nativeLink);
        nativeLink.click();
        document.body.removeChild(nativeLink);
      }
    } catch (err: any) {
      console.error('Error during secure download:', err);
      const targetUrl = order.resultFile || order.successLink || '';
      if (targetUrl && !targetUrl.startsWith('data:')) {
        window.open(targetUrl, '_blank');
      } else if (targetUrl && targetUrl.startsWith('data:')) {
        downloadBase64(targetUrl, `document_${order.id || 'file'}.pdf`);
      } else {
        alert('⚠️ ফাইল ডাউনলোডে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
      }
    } finally {
      setDownloadingOrderId(null);
    }
  };

  const handleCopyOrderLink = async (order: Order) => {
    if (!order.successLink) return;
    navigator.clipboard.writeText(order.successLink);
    try {
      if (order.id) {
        await updateDoc(doc(db, 'orders', order.id), { isCopyExpired: true });
        setOrders(prev => prev.map(o => o.id === order.id ? { ...o, isCopyExpired: true } : o));
      }
    } catch (e) {
      console.error('Failed to update copy status:', e);
    }
    alert('✅ লিংকটি সফলভাবে কপি করা হয়েছে! নিয়ম অনুযায়ী এটি এখন লক হয়ে গেছে (১ বার কপি লিমিট)।');
  };

  const handlePlaceOrder = async () => {
    if (!selectedProduct || (!orderData.trim() && orderFiles.length === 0) || !userProfile) return;
    
    if (userProfile.balance < currentPrice) {
      alert('Insufficient balance. Please contact admin to recharge.');
      setIsPlacingOrder(false); // Make sure to stop loading
      return;
    }

    setIsPlacingOrder(true);
    try {
      const newOrder = {
        uid: userProfile.uid,
        userEmail: userProfile.email,
        serviceId: selectedProduct.id,
        serviceTitle: selectedProduct.titleBn + (selectedOptions.length > 0 ? ` (${selectedOptions.map(o => o.name).join(', ')})` : '') + (quantity > 1 ? ` [Q: ${quantity}]` : ''),
        status: 'pending',
        data: orderData,
        fileURLs: orderFiles,
        price: currentPrice,
        createdAt: serverTimestamp()
      };

      const docRef = await addDoc(collection(db, 'orders'), newOrder);
      const orderId = docRef.id;
      
      // Deduct balance from user
      const userRef = doc(db, 'users', userProfile.uid);
      await updateDoc(userRef, {
        balance: Number(userProfile.balance) - Number(currentPrice)
      });
      
      // Optimistic update
      if (setUserProfile) {
        setUserProfile(prev => prev ? { ...prev, balance: Number(prev.balance) - Number(currentPrice) } : prev);
      }
      
      // Send Notifications to Admin for all orders
      console.log("Sending admin notification for order.");
      sendAdminNotifications(`New Order! User: ${userProfile.email}, Service: ${selectedProduct.titleBn}`);

      // API Reselling Forwarding
      if (globalSettings?.isApiResellingActive && globalSettings?.providerApiUrl && globalSettings?.providerApiKey) {
        try {
          await axios.post('/api/reseller/forward', {
            providerUrl: globalSettings.providerApiUrl,
            apiKey: globalSettings.providerApiKey,
            orderData: {
              ...newOrder,
              providerServiceId: selectedProduct.providerServiceId
            }
          });
          console.log('Order forwarded to provider successfully');
        } catch (apiError) {
          console.error('Failed to forward order to provider:', apiError);
        }
      }

      let apiSuccessLink: string | null = null;
      if (selectedProduct.id === 101 && globalSettings?.isAutoSignApiActive) {
        try {
          const response = await axios.post('/api/service/auto-sign', {
            nid: orderData,
            apiKey: globalSettings.autoSignApiKey,
            isTokenBased: globalSettings.isAutoSignTokenBased,
            tokenUrl: globalSettings.autoSignTokenUrl
          });
          handleProviderRateSignal(101, response.data);
          if (response.data.success) {
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(response.data.data.pdfUrl)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(101, e.response.data); console.error("Auto Sign API failed", e); }
      } else if (selectedProduct.id === 102 && globalSettings?.isInfoVerifyApiActive) {
        try {
          const response = await axios.post('/api/service/info-verify', {
            category: selectedOptions.length > 0 ? selectedOptions.map(o => o.name).join(', ') : 'Biometric Checker',
            number: orderData.trim(),
            phone: orderData.trim(),
            apiKey: (globalSettings.infoVerifyApiKey || '').trim(),
            apiUrl: (globalSettings.infoVerifyApiUrl || '').trim(),
            isTokenBased: globalSettings.isInfoVerifyTokenBased,
            tokenUrl: (globalSettings.infoVerifyTokenUrl || '').trim()
          });
          handleProviderRateSignal(102, response.data);
          if (response.data.success) {
            const pdfOrDocUrl = response.data.data?.pdfUrl || response.data.data?.documentUrl;
            apiSuccessLink = pdfOrDocUrl
              ? `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(pdfOrDocUrl)}`
              : "Verification Successful: " + JSON.stringify(response.data.data?.details);
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(102, e.response.data); console.error("Info Verify / Biometric API failed", e); }
      } else if (selectedProduct.id === 103 && globalSettings?.isServerCopyApiActive) {
        try {
          const lines = orderData.split('\n');
          const nid = lines[0]?.split(':')[1]?.trim() || lines[0]?.trim();
          const dob = lines[1]?.split(':')[1]?.trim() || lines[1]?.trim();
          const response = await axios.post('/api/service/server-copy', {
            nid,
            dob,
            apiKey: (globalSettings.serverCopyApiKey || '').trim(),
            apiUrl: (globalSettings.serverCopyApiUrl || '').trim(),
            isTokenBased: globalSettings.isServerCopyTokenBased,
            tokenUrl: (globalSettings.serverCopyTokenUrl || '').trim()
          });
          handleProviderRateSignal(103, response.data);
          if (response.data.success && (response.data.data?.documentUrl || response.data.data?.pdfUrl)) {
            const url = response.data.data.documentUrl || response.data.data.pdfUrl;
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(url)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(103, e.response.data); console.error("Server Copy API failed", e); }
      } else if (selectedProduct.id === 104 && globalSettings?.isAutoNidApiActive) {
        try {
          const lines = orderData.split('\n');
          const nid = lines[0]?.split(':')[1]?.trim() || lines[0]?.trim();
          const dob = lines[1]?.split(':')[1]?.trim() || lines[1]?.trim();
          const response = await axios.post('/api/service/auto-nid', {
            nid,
            dob,
            apiKey: globalSettings.autoNidApiKey,
            apiUrl: globalSettings.autoNidApiUrl,
            isTokenBased: globalSettings.isAutoNidTokenBased,
            tokenUrl: globalSettings.autoNidTokenUrl
          });
          handleProviderRateSignal(104, response.data);
          if (response.data.success && response.data.data?.pdfUrl) {
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(response.data.data.pdfUrl)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(104, e.response.data); console.error("Auto NID API failed", e); }
      } else if (selectedProduct.id === 105 && globalSettings?.isSmartVoterApiActive) {
        try {
          // Assuming orderData stores search fields somehow, or we need to update UI to collect these
          // For now, assume orderData contains them as string/JSON
          let searchFields;
          try { searchFields = JSON.parse(orderData); } catch(e) { searchFields = { query: orderData }; }
          
          const response = await axios.post('/api/service/smart-voter-search', {
            ...searchFields,
            apiKey: globalSettings.smartVoterApiKey,
            isTokenBased: globalSettings.isSmartVoterTokenBased,
            tokenUrl: globalSettings.smartVoterTokenUrl
          });
          handleProviderRateSignal(105, response.data);
          if (response.data.success) {
            apiSuccessLink = "Search Result: " + JSON.stringify(response.data.data);
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(105, e.response.data); console.error("Smart Voter Search API failed", e); }
      } else if (selectedProduct.id === 111 && globalSettings?.isVoterListApiActive) {
        try {
          const areaName = orderData.replace(/^আসন বা ভোটার এলাকার নাম:\s*/i, '').trim();
          const response = await axios.post('/api/service/voter-list', {
            areaName,
            apiKey: (globalSettings.voterListApiKey || '').trim(),
            apiUrl: (globalSettings.voterListApiUrl || '').trim(),
            isTokenBased: globalSettings.isVoterListTokenBased,
            tokenUrl: (globalSettings.voterListTokenUrl || '').trim()
          });
          handleProviderRateSignal(111, response.data);
          if (response.data.success && response.data.data?.pdfUrl) {
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(response.data.data.pdfUrl)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(111, e.response.data); console.error("Voter List API failed", e); }
      } else if (selectedProduct.id === 112 && globalSettings?.isTinCertApiActive) {
        try {
          const tin = orderData.replace(/^TIN Number:\s*/i, '').trim();
          const response = await axios.post('/api/service/tin-certificate', {
            tin,
            apiKey: (globalSettings.tinCertApiKey || '').trim(),
            apiUrl: (globalSettings.tinCertApiUrl || '').trim(),
            isTokenBased: globalSettings.isTinCertTokenBased,
            tokenUrl: (globalSettings.tinCertTokenUrl || '').trim()
          });
          handleProviderRateSignal(112, response.data);
          if (response.data.success && response.data.data?.pdfUrl) {
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(response.data.data.pdfUrl)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(112, e.response.data); console.error("TIN Certificate API failed", e); }
      } else if (selectedProduct.id === 113 && globalSettings?.isNidPassSetApiActive) {
        try {
          const lines = orderData.split('\n');
          const nid = lines[0]?.split(':')[1]?.trim() || '';
          const dob = lines[1]?.split(':')[1]?.trim() || '';
          const token = lines[2]?.split(':')[1]?.trim() || '';
          const response = await axios.post('/api/service/nid-pass-set', {
            nid,
            dob,
            token,
            apiKey: (globalSettings.nidPassSetApiKey || '').trim(),
            apiUrl: (globalSettings.nidPassSetApiUrl || '').trim(),
            isTokenBased: globalSettings.isNidPassSetTokenBased,
            tokenUrl: (globalSettings.nidPassSetTokenUrl || '').trim()
          });
          handleProviderRateSignal(113, response.data);
          if (response.data.success && response.data.data?.pdfUrl) {
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(response.data.data.pdfUrl)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(113, e.response.data); console.error("NID User Pass Set API failed", e); }
      } else if (selectedProduct.id === 114 && globalSettings?.isNidVerifyApiActive) {
        try {
          const lines = orderData.split('\n');
          const nid = lines[0]?.split(':')[1]?.trim() || lines[0]?.trim();
          const dob = lines[1]?.split(':')[1]?.trim() || lines[1]?.trim();
          const response = await axios.post('/api/service/nid-verify', {
            nid,
            dob,
            apiKey: (globalSettings.nidVerifyApiKey || '').trim(),
            apiUrl: (globalSettings.nidVerifyApiUrl || '').trim(),
            isTokenBased: globalSettings.isNidVerifyTokenBased,
            tokenUrl: (globalSettings.nidVerifyTokenUrl || '').trim()
          });
          handleProviderRateSignal(114, response.data);
          if (response.data.success && (response.data.data?.documentUrl || response.data.data?.pdfUrl)) {
            const url = response.data.data.documentUrl || response.data.data.pdfUrl;
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(url)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(114, e.response.data); console.error("Server Copy (NID Verify) API failed", e); }
      } else if (selectedProduct.id === 115 && globalSettings?.isNidToTinApiActive) {
        try {
          const lines = orderData.split('\n');
          const nid = lines[0]?.split(':')[1]?.trim() || lines[0]?.trim();
          const dob = lines[1]?.split(':')[1]?.trim() || '';
          const response = await axios.post('/api/service/nid-to-tin', {
            nid,
            dob,
            apiKey: (globalSettings.nidToTinApiKey || '').trim(),
            apiUrl: (globalSettings.nidToTinApiUrl || '').trim(),
            isTokenBased: globalSettings.isNidToTinTokenBased,
            tokenUrl: (globalSettings.nidToTinTokenUrl || '').trim()
          });
          handleProviderRateSignal(115, response.data);
          if (response.data.success && (response.data.data?.documentUrl || response.data.data?.pdfUrl)) {
            const url = response.data.data.documentUrl || response.data.data.pdfUrl;
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(url)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(115, e.response.data); console.error("NID to TIN Checker API failed", e); }
      } else if (selectedProduct.id === 116 && globalSettings?.isNagadPinResetApiActive) {
        try {
          const mobile = orderData.replace(/^Mobile Number:\s*/i, '').trim();
          const response = await axios.post('/api/service/nagad-pin-reset', {
            mobile,
            apiKey: (globalSettings.nagadPinResetApiKey || '').trim(),
            apiUrl: (globalSettings.nagadPinResetApiUrl || '').trim(),
            isTokenBased: globalSettings.isNagadPinResetTokenBased,
            tokenUrl: (globalSettings.nagadPinResetTokenUrl || '').trim()
          });
          handleProviderRateSignal(116, response.data);
          if (response.data.success && (response.data.data?.documentUrl || response.data.data?.pdfUrl)) {
            const url = response.data.data.documentUrl || response.data.data.pdfUrl;
            apiSuccessLink = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(url)}`;
            setSuccessLink(apiSuccessLink);
          }
        } catch (e: any) { if (e?.response?.data) handleProviderRateSignal(116, e.response.data); console.error("Nagad PIN Reset API failed", e); }
      }

      // Check if it's Drive Link Mode first to bypass secure link generation
      const firstAutoOption = selectedOptions.find(opt => opt.autoDeliveryLink);
      if (firstAutoOption?.autoDeliveryLink) {
        // Create secure link that expires in 5 minutes
        const secureUrl = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(firstAutoOption.autoDeliveryLink)}`;
        setSuccessLink(secureUrl);
      } else if (selectedProduct.autoDeliveryLink) {
        const secureUrl = `${window.location.origin}/api/secure-link/${orderId}?url=${encodeURIComponent(selectedProduct.autoDeliveryLink)}`;
        setSuccessLink(secureUrl);
      } else if (!apiSuccessLink) {
        setSuccessLink(null);
      }
      
      // API Reselling Forwarding
      if (globalSettings?.isApiResellingActive && globalSettings?.providerApiUrl && globalSettings?.providerApiKey) {
        try {
          await axios.post('/api/reseller/forward', {
            providerUrl: globalSettings.providerApiUrl,
            apiKey: globalSettings.providerApiKey,
            orderData: {
              service: selectedProduct.id,
              data: orderData,
              external_id: userProfile.uid + '_' + Date.now()
            }
          });
          console.log('Order forwarded to provider successfully');
        } catch (apiError) {
          console.error('Failed to forward order to provider:', apiError);
        }
      }
      
      setSelectedProduct(null);
      setOrderData('');
      setActiveTab('history');
      setShowSuccess(true);
      onOrderPlaced(newOrder);
    } catch (error: any) {
      console.error('Full Error placing order:', error);
      const errorMessage = typeof error === 'string' ? error : (error.message || (error.code ? `${error.code}: ${error.message}` : JSON.stringify(error)) || 'Failed to place order. Please try again.');
      alert(errorMessage);
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const icons = {
    LayoutGrid, Smartphone, CreditCard, FileText, ShieldCheck, 
    UserCheck, MapPin, Globe, Search, Zap, Clock, Tag, 
    Fingerprint, Landmark, Briefcase, GraduationCap, Heart, 
    ShoppingCart, Settings, Bell, Info, HelpCircle, Mail, Phone
  };

  const getIcon = (product: Product) => {
    if (product.iconName && icons[product.iconName as keyof typeof icons]) {
      return icons[product.iconName as keyof typeof icons];
    }
    return product.icon || LayoutGrid;
  };

  const [dismissedCompletedServices, setDismissedCompletedServices] = useState<number[]>([]);

  const getServiceStatus = (serviceId: number) => {
    // Find the latest non-rejected order for this user for this service
    const relevantOrder = orders.find(o => o.serviceId === serviceId && o.status !== 'rejected');
    if (!relevantOrder) return { status: 'idle' };
    
    if (relevantOrder.status === 'pending' || relevantOrder.status === 'processing') {
      return { status: 'processing', order: relevantOrder };
    }
    
    if (relevantOrder.status === 'completed' && !dismissedCompletedServices.includes(serviceId)) {
      return { status: 'completed', order: relevantOrder };
    }
    
    return { status: 'idle' };
  };

  const HARDCODED_PREMIUM_IDS = new Set([101, 102, 103, 104, 105, 111, 112, 113, 114, 115, 116]);

  const openServiceTarget = (product: Product) => {
    if (!product.isActive) return;
    if (product.id === 105) {
      setSmartVoterModalOpen(true);
    } else if (HARDCODED_PREMIUM_IDS.has(product.id)) {
      setActiveTab('premium');
      setTimeout(() => {
        const el = document.getElementById(`premium-service-${product.id}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('ring-4', 'ring-indigo-500/40');
          setTimeout(() => el.classList.remove('ring-4', 'ring-indigo-500/40'), 1800);
        }
      }, 150);
    } else {
      setSelectedProduct(product);
    }
  };

  const filteredProducts = products
    .filter(p => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = 
        !q ||
        p.titleBn.toLowerCase().includes(q) ||
        p.titleEn.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      
      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
      
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

  const categories = ['All', ...Array.from(new Set(products.map(p => p.category).filter(Boolean)))];

  const rechargeProduct = {
    id: 999,
    titleBn: 'রিচার্জ ব্যালেন্স',
    titleEn: 'Recharge Balance',
    price: 0,
    isActive: true,
    category: 'SYSTEM',
    color: 'bg-emerald-500',
    icon: Wallet
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return 'text-amber-500 bg-amber-500/10 border-amber-500/20';
      case 'processing': return 'text-blue-500 bg-blue-500/10 border-blue-500/20';
      case 'completed': return 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20';
      case 'rejected': return 'text-red-500 bg-red-500/10 border-red-500/20';
      default: return 'text-slate-500 bg-slate-500/10 border-slate-500/20';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending': return Clock;
      case 'processing': return Zap;
      case 'completed': return CheckCircle2;
      case 'rejected': return XCircle;
      default: return AlertTriangle;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Sidebar */}
      <aside className={cn(
        "fixed left-0 top-0 bottom-0 bg-white border-r border-slate-200 transition-[width] duration-300 z-50 hidden lg:flex flex-col",
        isSidebarOpen ? "w-64" : "w-20"
      )}>
        <div className="p-6 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3 overflow-hidden">
            <Logo className="w-10 h-10 flex-shrink-0" src={globalSettings.logoUrl} />
            {isSidebarOpen && (
              <div className="flex flex-col">
                <span className="text-xl font-black tracking-tight text-slate-900 leading-none mt-1">{globalSettings.siteName || 'All Services'}</span>
                <span className="text-[10px] font-bold tracking-widest text-slate-500 uppercase mt-0.5">{globalSettings.siteDescription || 'PLATFORM'}</span>
              </div>
            )}
          </div>
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 transition-colors"
          >
            {isSidebarOpen ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'dashboard' ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "Dashboard" : ""}
          >
            <Home className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Dashboard</span>}
          </button>
          <button 
            onClick={() => setActiveTab('services')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'services' ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "Services" : ""}
          >
            <LayoutDashboard className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Services</span>}
          </button>
          <button 
            onClick={() => setActiveTab('premium')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'premium' ? "bg-yellow-50 text-yellow-700 shadow-sm" : "text-yellow-600 hover:bg-yellow-50/50"
            )}
            title={!isSidebarOpen ? "Premium Services" : ""}
          >
            <Crown className={cn("w-5 h-5 flex-shrink-0", !userProfile.isPremium && "text-slate-400")} />
            {isSidebarOpen && (
              <div className="flex flex-col items-start leading-none gap-1">
                <span>Premium Services</span>
                {!userProfile.isPremium && <span className="text-[8px] font-black uppercase tracking-tighter text-slate-400 bg-slate-100 px-1 rounded">Locked</span>}
              </div>
            )}
          </button>
          <button 
            onClick={() => setActiveTab('history')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'history' ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "My Orders" : ""}
          >
            <History className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>My Orders</span>}
          </button>
          <button 
            onClick={() => setShowCompletedOrdersPicker(true)}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'completed-orders' || activeTab === 'premium-orders' ? "bg-emerald-50 text-emerald-600" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "Completed Orders" : ""}
          >
            <CheckCircle className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Completed Orders</span>}
          </button>
          <button 
            onClick={() => setActiveTab('rejected')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'rejected' ? "bg-red-50 text-red-600" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "Rejected Order Management" : ""}
          >
            <XCircle className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Rejected Order Management</span>}
          </button>
          <button 
            onClick={() => setActiveTab('settings')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium",
              activeTab === 'settings' ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? "Settings" : ""}
          >
            <Settings className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Settings</span>}
          </button>
          <button 
            onClick={() => setShowRechargeModal(true)}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium text-emerald-600 hover:bg-emerald-50"

            title={!isSidebarOpen ? "Recharge Balance" : ""}
          >
            <Wallet className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Recharge Balance</span>}
          </button>
          
          <button 
            onClick={() => setSmartVoterModalOpen(true)}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium text-teal-600 hover:bg-teal-50"

            title={!isSidebarOpen ? "স্মার্ট ভোটার অনুসন্ধান" : ""}
          >
            <UserCheck className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && (
              <div className="flex flex-col items-start leading-tight">
                <span>স্মার্ট ভোটার অনুসন্ধান</span>
                <span className="text-[10px] font-bold text-teal-500">৳{calculatePrice(products.find(p => Number(p.id) === 105)?.price ?? 50, products.find(p => Number(p.id) === 105)).toFixed(2)}</span>
              </div>
            )}
          </button>

          <div className="pt-4 pb-2">
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Categories</p>}
            <div className="space-y-1">
              {categories.map(cat => (
                <button 
                  key={cat}
                  onClick={() => {
                    setSelectedCategory(cat);
                    setActiveTab('services');
                  }}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all font-medium text-sm",
                    selectedCategory === cat && activeTab === 'services' 
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20" 
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
            title={!isSidebarOpen ? cat : ""}
                >
                  <Tag className={cn("w-4 h-4 flex-shrink-0", selectedCategory === cat && activeTab === 'services' ? "text-white" : "text-indigo-400")} />
                  {isSidebarOpen && <span className="truncate">{cat}</span>}
                </button>
              ))}
            </div>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200">
          {isSidebarOpen ? (
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-100 rounded-xl flex items-center justify-center">
                  <Wallet className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Balance</p>
                  <p className="text-lg font-bold text-emerald-600">৳{userProfile.balance.toLocaleString()}</p>
                </div>
              </div>
              <button 
                onClick={() => setShowRechargeModal(true)}
                className="w-full py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-500/20 hover:bg-emerald-700 transition-all"
              >
                Recharge Now
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 bg-emerald-100 rounded-xl flex flex-col items-center justify-center text-emerald-600 cursor-help group relative">
                <Wallet className="w-5 h-5" />
                <div className="absolute left-full ml-2 px-2 py-1 bg-slate-800 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50">
                  Balance: ৳{userProfile.balance.toLocaleString()}
                </div>
              </div>
              <button 
                onClick={() => setShowRechargeModal(true)}
                className="w-10 h-10 bg-emerald-600 text-white rounded-xl flex items-center justify-center hover:bg-emerald-700 transition-all shadow-md shadow-emerald-500/20"

                title="Recharge Now"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>

        {globalSettings?.whatsappGroupLink && isSidebarOpen && (
          <div className="p-4 border-t border-slate-200">
            <a 
              href={globalSettings.whatsappGroupLink}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-3 px-4 py-3 bg-emerald-500 text-white hover:bg-emerald-600 rounded-2xl transition-all font-bold text-sm shadow-lg shadow-emerald-500/20"
            >
              <PhoneCall className="w-5 h-5" />
              Join WhatsApp Group
            </a>
          </div>
        )}

        <div className="p-4 border-t border-slate-200">
          <button 
            onClick={onSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all font-medium"

            title={!isSidebarOpen ? "Sign Out" : ""}
          >
            <LogOut className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className={cn(
        "min-h-screen transition-[padding] duration-300",
        isSidebarOpen ? "lg:pl-64" : "lg:pl-20"
      )}>
        {/* Header */}
        <header className="h-20 bg-white/80 backdrop-blur-md border-b border-slate-200 sticky top-0 z-40 px-6 flex items-center justify-between">
          <div className="flex items-center gap-4 flex-1 max-w-xl">
            <div className="relative w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search services..." 
                value={searchQuery || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (val.trim() && activeTab !== 'services') {
                    setActiveTab('services');
                  }
                }}
                className="w-full bg-slate-100 border-none rounded-2xl pl-12 pr-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-slate-900 placeholder-slate-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={toggleDarkMode}
              className={cn(
                "p-2.5 rounded-2xl transition-all shadow-lg",
                isDarkMode 
                  ? "bg-slate-800 text-white hover:bg-slate-700" 
                  : "bg-blue-600 text-white hover:bg-blue-700"
              )}
            >
              {isDarkMode ? <Moon className="w-5 h-5 fill-current" /> : <Sun className="w-5 h-5 fill-current" />}
            </button>

            <div className="flex flex-col items-end gap-0.5 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
              <div className="flex items-center gap-2">
                <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-sm font-bold text-emerald-600">৳{userProfile.balance.toLocaleString()}</span>
                <button 
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!userProfile?.uid && !userProfile?.email) return;
                    try {
                      let latestData: UserProfile | null = null;
                      if (userProfile.uid) {
                        const userSnap = await getDoc(doc(db, 'users', userProfile.uid));
                        if (userSnap.exists()) {
                          latestData = { ...userSnap.data(), uid: userSnap.data().uid || userSnap.id } as UserProfile;
                        } else {
                          const qUid = query(collection(db, 'users'), where('uid', '==', userProfile.uid), limit(1));
                          const uidSnap = await getDocs(qUid);
                          if (!uidSnap.empty) {
                            const d = uidSnap.docs[0];
                            latestData = { ...d.data(), uid: d.data().uid || d.id } as UserProfile;
                          }
                        }
                      }
                      if (!latestData && userProfile.email) {
                        const qEmail = query(collection(db, 'users'), where('email', '==', userProfile.email.trim().toLowerCase()), limit(1));
                        const emailSnap = await getDocs(qEmail);
                        if (!emailSnap.empty) {
                          const d = emailSnap.docs[0];
                          latestData = { ...d.data(), uid: d.data().uid || d.id } as UserProfile;
                        }
                      }
                      if (latestData) {
                        const normalized = { ...latestData, balance: Number(latestData.balance ?? 0) };
                        setUserProfile?.(normalized);
                        try {
                          const demoSession = localStorage.getItem('demo_session');
                          if (demoSession) {
                            const session = JSON.parse(demoSession);
                            localStorage.setItem('demo_session', JSON.stringify({ ...session, profile: normalized }));
                          }
                        } catch (_) {}
                      }
                    } catch (err) {
                      console.error('Refresh balance error:', err);
                    }
                  }}
                  className="ml-1 p-1 text-slate-400 hover:text-indigo-600 transition-colors"
                  title="Refresh Balance"
                >
                  <History className="w-3 h-3" />
                </button>
                <button 
                  onClick={() => setShowRechargeModal(true)}
                  className="ml-1 p-1 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-all"

                  title="Recharge"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              </div>
              {userProfile.userId && <p className="text-[9px] font-bold text-indigo-600 leading-none">ID: {userProfile.userId}</p>}
            </div>
            <div className="relative">
              <button 
                onClick={() => setShowNotifications(!showNotifications)}
                className="p-2.5 bg-slate-100 rounded-2xl text-slate-500 hover:text-indigo-600 transition-all relative"
              >
                <Bell className="w-5 h-5" />
                {orders.some(o => o.status !== 'pending') && (
                  <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white" />
                )}
              </button>

              <AnimatePresence>
                {showNotifications && (
                  <>
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowNotifications(false)}
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="absolute right-0 mt-3 w-80 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden"
                    >
                      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="font-bold text-slate-900">Notifications</h3>
                        <span className="text-[10px] bg-indigo-100 text-indigo-600 px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
                          Recent
                        </span>
                      </div>
                      <div className="max-h-[400px] overflow-y-auto">
                        {orders.length === 0 ? (
                          <div className="p-8 text-center">
                            <Bell className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                            <p className="text-sm text-slate-500">No notifications yet</p>
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-50">
                            {orders.slice(0, 5).map((order) => (
                              <div key={order.id} className="p-4 hover:bg-slate-50 transition-colors text-slate-900">
                                <div className="flex gap-3">
                                  <div className={cn(
                                    "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                                    order.status === 'completed' ? "bg-emerald-100 text-emerald-600" :
                                    order.status === 'rejected' ? "bg-red-100 text-red-600" :
                                    "bg-amber-100 text-amber-600"
                                  )}>
                                    {order.status === 'completed' ? <CheckCircle2 className="w-4 h-4" /> :
                                     order.status === 'rejected' ? <XCircle className="w-4 h-4" /> :
                                     <Clock className="w-4 h-4" />}
                                  </div>
                                  <div className="space-y-1 text-left">
                                    <p className="text-sm font-medium leading-none">
                                      {order.serviceTitle}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                      Your order is <span className={cn(
                                        "font-bold",
                                        order.status === 'completed' ? "text-emerald-600" :
                                        order.status === 'rejected' ? "text-red-600" :
                                        "text-amber-600"
                                      )}>{order.status}</span>
                                    </p>
                                    <p className="text-[10px] text-slate-400">
                                      {order.createdAt?.toDate?.().toLocaleString() || 'Just now'}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {orders.length > 0 && (
                        <button 
                          onClick={() => {
                            setActiveTab('history');
                            setShowNotifications(false);
                          }}
                          className="w-full p-3 text-xs text-center text-indigo-600 hover:text-indigo-700 bg-slate-50 font-bold transition-colors"
                        >
                          View All Orders
                        </button>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            <div className="flex items-center gap-3 pl-4 border-l border-slate-200">
              <div className="text-right hidden sm:block">
                <p className="text-sm font-bold text-slate-900">{userProfile.displayName}</p>
                <div className="flex flex-col items-end">
                  <p className="text-[10px] text-slate-500">{userProfile.email}</p>
                  {userProfile.userId && <p className="text-[10px] text-indigo-600 font-bold">ID: {userProfile.userId}</p>}
                  {userProfile.whatsapp && <p className="text-[10px] text-emerald-600 font-medium">WA: {userProfile.whatsapp}</p>}
                </div>
              </div>
              <img src={userProfile.photoURL} alt="Avatar" className="w-10 h-10 rounded-2xl border-2 border-slate-200" />
            </div>
          </div>
        </header>

        {/* Dynamic Scrolling Notice */}
        {globalSettings?.marqueeText && (
          <div className="bg-indigo-600 py-2 border-b border-indigo-700 overflow-hidden relative shadow-sm">
            <div className="flex whitespace-nowrap">
              <motion.div 
                animate={{ x: [0, -1000] }}
                transition={{ 
                  duration: 30, 
                  repeat: Infinity, 
                  ease: "linear" 
                }}
                className="flex gap-24 items-center pr-24"
              >
                <div className="flex items-center gap-4 text-white">
                  <Megaphone className="w-4 h-4" />
                  <span className="text-sm font-bold tracking-wide">{globalSettings.marqueeText}</span>
                </div>
                <div className="flex items-center gap-4 text-white">
                  <Megaphone className="w-4 h-4" />
                  <span className="text-sm font-bold tracking-wide">{globalSettings.marqueeText}</span>
                </div>
                <div className="flex items-center gap-4 text-white">
                  <Megaphone className="w-4 h-4" />
                  <span className="text-sm font-bold tracking-wide">{globalSettings.marqueeText}</span>
                </div>
              </motion.div>
            </div>
          </div>
        )}

        <div className="p-6 lg:p-8">
          {activeTab === 'dashboard' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-3xl font-black tracking-tight text-slate-900 flex items-center gap-3">
                  <Home className="w-8 h-8 text-indigo-600" />
                  Dashboard
                </h1>
                <p className="text-slate-500 mt-1 font-medium">Overview of your orders</p>
              </div>

              <div className="bg-[#1e2330] rounded-xl border border-amber-500/50 p-6 flex flex-col md:flex-row items-center justify-between gap-4 shadow-lg mb-8">
                <div className="flex items-start md:items-center gap-4">
                  <svg viewBox="0 0 24 24" className="w-8 h-8 text-amber-500 fill-current flex-shrink-0" xmlns="http://www.w3.org/2000/svg">
                    <path d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993.0004.5511-.4482.9997-.9993.9997zm-11.046 0c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993.0004.5511-.4482.9997-.9993.9997zm11.4045-6.02l1.9973-3.4592a.415.415 0 0 0-.1521-.5676.416.416 0 0 0-.5684.1521l-2.022 3.503C15.6982 8.3248 13.9168 7.95 12 7.95s-3.6982.3748-5.1363.9997L4.8417 5.4468a.4173.4173 0 0 0-.5684-.1521.4155.4155 0 0 0-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3432-4.1021-2.6889-7.5743-6.1185-9.4396z"/>
                  </svg>
                  <div>
                    <h3 className="text-amber-500 font-bold mb-1">Install Web APK</h3>
                    <p className="text-[#94a3b8] text-sm">Install the APK on your device. It's lightweight, and required for the best experience..</p>
                  </div>
                </div>
                <button 
                  onClick={() => window.open(globalSettings?.apkLink || '/app.apk', '_blank')}
                  className="px-6 py-2 border border-amber-500 text-amber-500 rounded-lg font-medium hover:bg-amber-500 hover:text-slate-900 transition-colors flex-shrink-0"
                >
                  Install
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {(() => {
                  const startOfToday = new Date();
                  startOfToday.setHours(0, 0, 0, 0);
                  const todaysOrders = orders.filter(o => {
                    const orderDate = parseOrderDate(o.createdAt);
                    return orderDate ? orderDate >= startOfToday : false;
                  });

                  return (
                    <>
                      <div 
                        onClick={() => setActiveTab('history')}
                        className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all cursor-pointer group"
                      >
                        <div className="flex items-center justify-between mb-4">
                          <div className="p-3 bg-orange-100 text-orange-600 rounded-xl">
                            <Clock className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-medium px-2 py-1 bg-orange-50 text-orange-600 rounded-full">
                            Today's Activity
                          </span>
                        </div>
                        <h3 className="text-sm font-medium text-slate-500 mb-1">Pending Orders</h3>
                        <p className="text-3xl font-bold text-slate-900">
                          {todaysOrders.filter(o => o.status === 'pending' || o.status === 'processing').length}
                        </p>
                      </div>

                      <div 
                        onClick={() => setShowCompletedOrdersPicker(true)}
                        className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all cursor-pointer group"
                      >
                        <div className="flex items-center justify-between mb-4">
                          <div className="p-3 bg-emerald-100 text-emerald-600 rounded-xl">
                            <CheckCircle className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-medium px-2 py-1 bg-emerald-50 text-emerald-600 rounded-full">
                            Today's Done
                          </span>
                        </div>
                        <h3 className="text-sm font-medium text-slate-500 mb-1">Completed Orders</h3>
                        <p className="text-3xl font-bold text-slate-900">
                          {todaysOrders.filter(o => o.status === 'completed').length}
                        </p>
                      </div>

                      <div 
                        onClick={() => setActiveTab('rejected')}
                        className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all cursor-pointer group"
                      >
                        <div className="flex items-center justify-between mb-4">
                          <div className="p-3 bg-red-100 text-red-600 rounded-xl">
                            <XCircle className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-medium px-2 py-1 bg-red-50 text-red-600 rounded-full">
                            Today's Canceled
                          </span>
                        </div>
                        <h3 className="text-sm font-medium text-slate-500 mb-1">Canceled Orders</h3>
                        <p className="text-3xl font-bold text-slate-900">
                          {todaysOrders.filter(o => o.status === 'rejected').length}
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Quick Services Section directly on User Dashboard */}
              {(globalSettings?.isServiceManagementActive ?? true) && (
                <div className="space-y-6 pt-2">
                  {/* Instant / API Services */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
                          <Zap className="w-5 h-5 text-amber-500" />
                          ইনস্ট্যান্ট ও প্রিমিয়াম সার্ভিসসমূহ
                        </h2>
                        <p className="text-xs text-slate-500 font-medium">এক ক্লিকে সরাসরি সার্ভিস ফরম ওপেন করুন</p>
                      </div>
                      <button
                        onClick={() => setActiveTab('premium')}
                        className="text-xs font-bold px-3.5 py-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                      >
                        সব প্রিমিয়াম সার্ভিস দেখুন
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
                      {products
                        .filter(p => p.category === 'PREMIUM' || HARDCODED_PREMIUM_IDS.has(p.id))
                        .sort((a, b) => (a.displayOrder || a.id) - (b.displayOrder || b.id))
                        .map((product) => {
                          const Icon = getIcon(product);
                          const displayPrice = calculatePrice(product.price, product);
                          return (
                            <button
                              key={`dash-prem-${product.id}`}
                              onClick={() => openServiceTarget(product)}
                              disabled={!product.isActive}
                              className={cn(
                                "text-left bg-white rounded-2xl border border-slate-200 p-4 transition-all relative overflow-hidden group shadow-sm flex flex-col justify-between gap-3",
                                product.isActive ? "hover:border-indigo-400 hover:shadow-md cursor-pointer" : "opacity-60 cursor-not-allowed"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shadow-sm shrink-0", product.color || 'bg-indigo-600')}>
                                  <Icon className="w-5 h-5 text-white" />
                                </div>
                                <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                                  ৳{displayPrice}
                                </span>
                              </div>
                              <div>
                                <p className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug line-clamp-2">
                                  {product.titleBn}
                                </p>
                                <p className="text-[11px] text-slate-400 font-medium truncate mt-0.5">{product.titleEn}</p>
                              </div>
                              {!product.isActive && (
                                <span className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded w-fit">কাজ বন্ধ আছে</span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* All Available Services */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
                          <LayoutGrid className="w-5 h-5 text-indigo-600" />
                          সকল সার্ভিসসমূহ ({products.length})
                        </h2>
                        <p className="text-xs text-slate-500 font-medium">অর্ডার করতে যেকোনো সার্ভিসে ক্লিক করুন</p>
                      </div>
                      <button
                        onClick={() => {
                          setSelectedCategory('All');
                          setActiveTab('services');
                        }}
                        className="text-xs font-bold px-3.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
                      >
                        সব সার্ভিস ({products.length})
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {products
                        .filter(p => p.category !== 'PREMIUM')
                        .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
                        .map((product) => {
                          const Icon = getIcon(product);
                          const displayPrice = calculatePrice(product.price, product);
                          return (
                            <div
                              key={`dash-reg-${product.id}`}
                              onClick={() => openServiceTarget(product)}
                              className={cn(
                                "bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5 transition-all relative overflow-hidden shadow-sm",
                                product.isActive ? "hover:border-indigo-400 hover:shadow-md cursor-pointer group" : "opacity-65 cursor-not-allowed"
                              )}
                            >
                              <div className={cn("w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm", product.color || 'bg-indigo-600')}>
                                <Icon className="w-5 h-5 text-white" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <h3 className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">{product.titleBn}</h3>
                                <p className="text-[11px] text-slate-400 truncate">{product.category} • {product.titleEn}</p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-xs font-black text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-lg">
                                  ৳{displayPrice}
                                </span>
                                {!product.isActive && (
                                  <p className="text-[10px] font-bold text-red-500 mt-1">বন্ধ</p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                </div>
              )}
            </div>


          )}

          {activeTab === 'services' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-3xl font-black tracking-tight text-slate-900 flex items-center gap-3">
                    <LayoutGrid className="w-8 h-8 text-indigo-600" />
                    Available Services
                  </h1>
                  <p className="text-slate-500 mt-1 font-medium">Select a service to place an order</p>
                </div>
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 w-fit">
                  মোট {filteredProducts.length}টি সার্ভিস
                </span>
              </div>

              {/* Category Filter Chips (works on mobile and desktop) */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {categories.map((cat) => (
                  <button
                    key={`svc-cat-${cat}`}
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer border",
                      selectedCategory === cat
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {!(globalSettings?.isServiceManagementActive ?? true) ? (
                <div className="bg-[#1e293b] rounded-3xl border border-slate-700 p-12 text-center max-w-2xl mx-auto mt-12 flex flex-col items-center justify-center gap-6">
                  <div className="w-24 h-24 bg-amber-500/10 rounded-full flex items-center justify-center animate-pulse">
                    <AlertTriangle className="w-12 h-12 text-amber-500" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-white mb-2">Service Maintenance</h2>
                    <p className="text-slate-400 text-lg">সাময়িক ভবে সাইটটির কাজ চলছে</p>
                  </div>
                  <div className="bg-slate-800/50 px-6 py-3 rounded-2xl border border-slate-700 text-slate-500 text-sm italic">
                    Please check back later.
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
                  {filteredProducts.map((product) => (
                    <motion.div 
                      key={product.id}
                      whileHover={product.isActive ? { y: -5 } : {}}
                      className={cn(
                        "bg-white rounded-3xl border border-slate-200 p-6 space-y-4 transition-all group relative overflow-hidden shadow-sm",
                        product.isActive ? "hover:border-indigo-500/50 cursor-pointer" : "opacity-75 cursor-not-allowed"
                          )}
                      onClick={() => openServiceTarget(product)}
                    >
                      {!product.isActive && (
                        <div className="absolute inset-0 bg-white/80 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-4 text-center rounded-3xl">
                          <div className="bg-red-50 text-red-600 px-3 py-1.5 rounded-lg text-xs font-bold border border-red-100 mb-2">
                            Temporarily Closed
                          </div>
                          <p className="text-xs text-slate-900 font-medium">কাজ বন্ধ আছে</p>
                        </div>
            )}
                      <div className="flex items-start justify-between gap-2">
                        <div className={cn("w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg", product.color || 'bg-indigo-600')}>
                          {(() => {
                            const Icon = getIcon(product);
                            return <Icon className="w-7 h-7 text-white" />;
                          })()}
                        </div>
                        <span className="text-sm font-black px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ৳{calculatePrice(product.price, product)}
                        </span>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">{product.category}</span>
                          {product.discountPrice && (
                            <span className="bg-emerald-50 text-emerald-600 text-[10px] font-black px-2 py-0.5 rounded-lg border border-emerald-100">
                              OFFER
                            </span>
            )}
                        </div>
                        <h3 className="text-lg font-black group-hover:text-indigo-600 transition-colors leading-tight text-slate-900">{product.titleBn}</h3>
                        <p className="text-xs text-slate-500 mt-1 font-medium">{product.titleEn}</p>
                        {product.shortDescription && (
                          <p className="text-xs text-slate-500 mt-3 line-clamp-2 leading-relaxed">{product.shortDescription}</p>
            )}
                      </div>
                      <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                        <span className="text-xs font-bold text-slate-500">
                          {HARDCODED_PREMIUM_IDS.has(product.id) ? 'ইন্সট্যান্ট / প্রিমিয়াম' : 'অর্ডার করুন'}
                        </span>
                        <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center transition-all", product.isActive ? "bg-slate-50 group-hover:bg-indigo-600 shadow-lg group-hover:shadow-indigo-500/20" : "bg-slate-50")}>
                          <ChevronRight className={cn("w-5 h-5", product.isActive ? "text-slate-400 group-hover:text-white" : "text-slate-300")} />
                        </div>
                      </div>
                    </motion.div>
                  ))}

              </div>
            )}
          </div>

          
          )}

          {activeTab === 'history' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-slate-900">My Orders</h1>
                <p className="text-slate-500 mt-1">Track your active service requests and their status</p>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm font-sans">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Service</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Price</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Files</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Admin Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 italic">
                      {orders.filter(o => o.status !== 'rejected' && o.status !== 'completed').length > 0 ? orders.filter(o => o.status !== 'rejected' && o.status !== 'completed').map((order, i) => {
                        const StatusIcon = getStatusIcon(order.status);
                        return (
                          <tr key={order.id || i} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900">{order.serviceTitle}</p>
                              <p className="text-[10px] text-slate-500">ID: {order.id?.slice(-8).toUpperCase()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">
                                {parseOrderDate(order.createdAt)?.toLocaleDateString() || '-'}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {parseOrderDate(order.createdAt)?.toLocaleTimeString() || ''}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-emerald-600">৳{order.price}</span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <div className={cn("inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap", getStatusColor(order.status))}>
                                  <StatusIcon className="w-3 h-3" />
                                  {order.status === 'pending' ? 'Pending' : order.status === 'processing' ? 'Processing' : order.status}
                                </div>
                                <button
                                  onClick={() => handleDeleteOrder(order.id!)}
                                  className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete Order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              {order.fileURLs && order.fileURLs.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {order.fileURLs.map((url, idx) => (
                                    <button 
                                      key={idx}
                                      onClick={() => window.open(url, '_blank')}
                                      className="text-[10px] bg-indigo-50 px-2 py-1 rounded text-indigo-700 hover:bg-indigo-100"
                                    >
                                      File {idx + 1}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400 italic">No files</span>
            )}
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-xs text-slate-400 italic">
                                {order.adminNote || 'No notes yet'}
                              </p>
                            </td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={6} className="px-6 py-20 text-center">
                            <div className="flex flex-col items-center gap-3 opacity-40">
                              <Package className="w-12 h-12 text-slate-700" />
                              <p className="text-slate-500 font-bold uppercase tracking-widest text-xs">No active orders</p>
                              <p className="text-[10px]">Your pending and processing orders will appear here.</p>
                            </div>
                          </td>
                        </tr>
            )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>


          )}

          {activeTab === 'completed-orders' && (
            <div className="space-y-8 animate-in fade-in duration-500">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-emerald-600">Completed Orders</h1>
                  <p className="text-slate-500 mt-1">Successfully processed service requests</p>
                </div>
                <div className="w-12 h-12 bg-emerald-100 rounded-2xl flex items-center justify-center">
                  <CheckCircle className="w-6 h-6 text-emerald-600" />
                </div>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm border-t-4 border-t-emerald-500 font-sans">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Service</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Price</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-center">Result</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 italic">
                      {orders.filter(o => o.status === 'completed' && !isPremium(o)).length > 0 ? orders.filter(o => o.status === 'completed' && !isPremium(o)).map((order, i) => {
                        return (
                          <tr key={order.id || `completed-${i}`} className="hover:bg-emerald-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900 border-l-4 border-emerald-500 pl-3">
                                {order.serviceTitle}
                              </p>
                              <p className="text-[10px] text-slate-400 pl-4">ID: {order.id?.slice(-8).toUpperCase()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">
                                {parseOrderDate(order.createdAt)?.toLocaleDateString() || '-'}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {parseOrderDate(order.createdAt)?.toLocaleTimeString() || ''}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-emerald-600 tracking-tighter">৳{order.price}</span>
                            </td>
                            <td className="px-6 py-4 text-center">
                              {(order.resultFile || order.successLink || extractNidDataFromOrder(order) || extractTinDataFromOrder(order)) ? (
                                <div className="flex items-center justify-center gap-2">
                                  {(order.resultFile || extractNidDataFromOrder(order) || extractTinDataFromOrder(order)) && (
                                    <>
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'view')}
                                        className="w-10 h-10 bg-emerald-600 text-white rounded-xl flex items-center justify-center hover:bg-emerald-700 transition-all shadow-md shadow-emerald-500/20 cursor-pointer"

                                        title="View Result"
                                      >
                                        <Eye className="w-5 h-5" />
                                      </button>
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'resultFile')}
                                        disabled={downloadingOrderId === order.id}
                                        className="w-10 h-10 bg-blue-600 text-white rounded-xl flex items-center justify-center hover:bg-blue-700 transition-all shadow-md shadow-blue-500/20 disabled:opacity-50 cursor-pointer"

                                        title="Download Result"
                                      >
                                        {downloadingOrderId === order.id ? (
                                          <Loader2 className="w-5 h-5 animate-spin" />
                                        ) : (
                                          <Download className="w-5 h-5" />
            )}
                                      </button>
                                    </>

            )}
                                  {order.successLink && (
                                    <>
                                      {!order.resultFile && (
                                        <button 
                                          onClick={() => handleSecureDownload(order, 'view')}
                                          className="w-10 h-10 bg-emerald-600 text-white rounded-xl flex items-center justify-center hover:bg-emerald-700 transition-all shadow-md shadow-emerald-500/20 cursor-pointer"

                                          title="View File"
                                        >
                                          <Eye className="w-5 h-5" />
                                        </button>
            )}
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'successLink')}
                                        disabled={downloadingOrderId === order.id}
                                        className="w-10 h-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"

                                        title="Download File"
                                      >
                                        {downloadingOrderId === order.id ? (
                                          <Loader2 className="w-5 h-5 animate-spin" />
                                        ) : (
                                          <Download className="w-5 h-5" />
            )}
                                      </button>
                                      {!order.isCopyExpired && !order.oneTimeDownload ? (
                                        <button 
                                          onClick={() => handleCopyOrderLink(order)}
                                          className="w-10 h-10 bg-slate-600 text-white rounded-xl flex items-center justify-center hover:bg-slate-700 transition-all shadow-md shadow-slate-500/20 cursor-pointer"

                                          title="Copy Link (One-Time Copy Limit)"
                                        >
                                          <Copy className="w-5 h-5" />
                                        </button>
                                      ) : (
                                        <button 
                                          disabled
                                          className="w-10 h-10 bg-slate-200 text-slate-400 rounded-xl flex items-center justify-center cursor-not-allowed"

                                          title="Already Copied - Locked (One-Time Copy Limit)"
                                        >
                                          <Lock className="w-5 h-5" />
                                        </button>
            )}
                                    </>
            )}
                                </div>
                              ) : (
                                <div className="flex flex-col items-center gap-1 opacity-40">
                                  <XCircle className="w-5 h-5 text-slate-400" />
                                  <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400">No File</span>
                                </div>
            )}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 whitespace-nowrap">
                                  COMPLETED
                                </span>
                                <button
                                  onClick={() => handleDeleteOrder(order.id!)}
                                  className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"

                                  title="Delete Order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                            <div className="flex flex-col items-center gap-2">
                              <CheckCircle className="w-10 h-10 mb-2 opacity-20" />
                              <p className="font-bold uppercase tracking-widest text-xs">No completed orders found</p>
                              <p className="text-[10px]">Your successfully processed orders will appear here.</p>
                            </div>
                          </td>
                        </tr>

                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>


          )}

          {activeTab === 'premium-orders' && (
            <div className="space-y-8 animate-in fade-in duration-500">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-amber-600">Premium Orders</h1>
                  <p className="text-slate-500 mt-1">Successfully processed premium orders</p>
                </div>
                <div className="w-12 h-12 bg-amber-100 rounded-2xl flex items-center justify-center">
                  <Crown className="w-6 h-6 text-amber-600" />
                </div>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm border-t-4 border-t-amber-500 font-sans">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Service</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Price</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-center">Result</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 italic">
                      {orders.filter(o => o.status === 'completed' && isPremium(o)).length > 0 ? orders.filter(o => o.status === 'completed' && isPremium(o)).map((order, i) => {
                        return (
                          <tr key={order.id || `premium-${i}`} className="hover:bg-amber-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900 border-l-4 border-amber-500 pl-3">
                                {order.serviceTitle}
                              </p>
                              <p className="text-[10px] text-slate-400 pl-4">ID: {order.id?.slice(-8).toUpperCase()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">
                                {parseOrderDate(order.createdAt)?.toLocaleDateString() || '-'}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {parseOrderDate(order.createdAt)?.toLocaleTimeString() || ''}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-amber-600 tracking-tighter">৳{order.price}</span>
                            </td>
                            <td className="px-6 py-4 text-center">
                              {(order.resultFile || order.successLink || extractNidDataFromOrder(order) || extractTinDataFromOrder(order)) ? (
                                <div className="flex items-center justify-center gap-2">
                                  {(order.resultFile || extractNidDataFromOrder(order) || extractTinDataFromOrder(order)) && (
                                    <>
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'view')}
                                        className="w-10 h-10 bg-amber-600 text-white rounded-xl flex items-center justify-center hover:bg-amber-700 transition-all shadow-md shadow-amber-500/20 cursor-pointer"

                                        title="View Result"
                                      >
                                        <Eye className="w-5 h-5" />
                                      </button>
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'resultFile')}
                                        disabled={downloadingOrderId === order.id}
                                        className="w-10 h-10 bg-blue-600 text-white rounded-xl flex items-center justify-center hover:bg-blue-700 transition-all shadow-md shadow-blue-500/20 text-center disabled:opacity-50 cursor-pointer"

                                        title="Download Result"
                                      >
                                        {downloadingOrderId === order.id ? (
                                          <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                                        ) : (
                                          <Download className="w-5 h-5 mx-auto" />
            )}
                                      </button>
                                    </>

            )}
                                  {order.successLink && (
                                    <>
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'successLink')}
                                        disabled={downloadingOrderId === order.id}
                                        className="w-10 h-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"

                                        title="Download File"
                                      >
                                        {downloadingOrderId === order.id ? (
                                          <Loader2 className="w-5 h-5 animate-spin" />
                                        ) : (
                                          <Download className="w-5 h-5" />
            )}
                                      </button>
                                      {!order.isCopyExpired && !order.oneTimeDownload ? (
                                        <button 
                                          onClick={() => handleCopyOrderLink(order)}
                                          className="w-10 h-10 bg-slate-600 text-white rounded-xl flex items-center justify-center hover:bg-slate-700 transition-all shadow-md shadow-slate-500/20 cursor-pointer"

                                          title="Copy Link (One-Time Copy Limit)"
                                        >
                                          <Copy className="w-5 h-5" />
                                        </button>
                                      ) : (
                                        <button 
                                          disabled
                                          className="w-10 h-10 bg-slate-200 text-slate-400 rounded-xl flex items-center justify-center cursor-not-allowed"

                                          title="Already Copied - Locked (One-Time Copy Limit)"
                                        >
                                          <Lock className="w-5 h-5" />
                                        </button>
            )}
                                    </>
            )}
                                </div>
                              ) : (
                                <div className="flex flex-col items-center gap-1 opacity-40">
                                  <XCircle className="w-5 h-5 text-slate-400" />
                                  <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400">No File</span>
                                </div>
            )}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-600/20 whitespace-nowrap">
                                  PREMIUM
                                </span>
                                <button
                                  onClick={() => handleDeleteOrder(order.id!)}
                                  className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"

                                  title="Delete Order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                            <div className="flex flex-col items-center gap-2">
                              <Crown className="w-10 h-10 mb-2 opacity-20" />
                              <p className="font-bold uppercase tracking-widest text-xs">No premium orders found</p>
                              <p className="text-[10px]">Your successfully processed premium orders will appear here.</p>
                            </div>
                          </td>
                        </tr>

                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>


          )}

          {activeTab === 'rejected' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-red-600">Rejected Orders</h1>
                <p className="text-slate-500 mt-1">Review your rejected requests and admin reasons</p>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm border-t-4 border-t-red-500">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Service</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Price</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Rejection Reason</th>
                        <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orders.filter(o => o.status === 'rejected').length > 0 ? orders.filter(o => o.status === 'rejected').map((order, i) => {
                        return (
                          <tr key={order.id || i} className="hover:bg-red-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900">{order.serviceTitle}</p>
                              <p className="text-[10px] text-slate-500">ID: {order.id?.slice(-6).toUpperCase()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">
                                {parseOrderDate(order.createdAt)?.toLocaleDateString() || '-'}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {parseOrderDate(order.createdAt)?.toLocaleTimeString() || ''}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-emerald-600">৳{order.price}</span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="bg-red-50 p-3 rounded-xl border border-red-100 min-w-[200px]">
                                <p className="text-xs font-bold text-red-600 leading-relaxed">
                                  {order.adminNote || (isPremium(order) ? 'No specific reason provided by api call' : 'No specific reason provided by admin')}
                                </p>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <div className={cn("inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap", getStatusColor('rejected'))}>
                                  <XCircle className="w-3 h-3" />
                                  REJECTED
                                </div>
                                <button
                                  onClick={() => handleDeleteOrder(order.id!)}
                                  className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"

            title="Delete Order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={5} className="px-6 py-20 text-center text-slate-400 italic">
                            No rejected orders found.
                          </td>
                        </tr>

                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

          )}

          {activeTab === 'premium' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
                  <Crown className="w-8 h-8 text-yellow-500" />
                  Premium Services
                </h1>
                <p className="text-slate-400 mt-1">Exclusive services for premium members</p>
              </div>

              {!(globalSettings?.isPremiumFeatureActive ?? true) ? (
                <div className="bg-[#1e293b] rounded-3xl border border-slate-700 p-12 text-center max-w-2xl mx-auto mt-12 flex flex-col items-center justify-center gap-6">
                  <div className="w-24 h-24 bg-amber-500/10 rounded-full flex items-center justify-center animate-pulse">
                    <AlertTriangle className="w-12 h-12 text-amber-500" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-white mb-2">Service Maintenance</h2>
                    <p className="text-slate-400 text-lg">সাময়িক ভবে সাইটটির কাজ চলছে</p>
                  </div>
                  <div className="bg-slate-800/50 px-6 py-3 rounded-2xl border border-slate-700 text-slate-500 text-sm italic">
                    Please check back later.
                  </div>
                </div>
              ) : !userProfile.isPremium && !globalSettings?.isPremiumFreeForEveryone ? (
                <div className="bg-[#1e293b] rounded-3xl border border-slate-700 p-8 text-center max-w-2xl mx-auto mt-12">
                  <div className="w-20 h-20 bg-yellow-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                    <Lock className="w-10 h-10 text-yellow-500" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-4">Unlock Premium Services</h2>
                  <p className="text-slate-400 mb-8">
                    Get access to exclusive premium services, faster processing times, and priority support. 
                    Unlock now for a one-time fee of <span className="text-emerald-400 font-bold">৳{globalSettings?.premiumUnlockFee || 500}</span>.
                  </p>
                  <button
                    onClick={handleUnlockPremium}
                    disabled={isUnlocking}
                    className="bg-gradient-to-r from-yellow-500 to-yellow-600 text-white px-8 py-3 rounded-xl font-bold hover:from-yellow-400 hover:to-yellow-500 transition-all shadow-lg shadow-yellow-500/20 disabled:opacity-50 flex items-center gap-2 mx-auto"
                  >
                    {isUnlocking ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <Crown className="w-5 h-5" />
                        Unlock for ৳{globalSettings?.premiumUnlockFee || 500}
                      </>
            )}
                  </button>
                </div>
              ) : (
                <div className="space-y-6">
                  {globalSettings?.isPremiumFreeForEveryone && (
                    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 text-emerald-400 font-semibold text-center text-sm shadow-sm">
                      🎉 বর্তমানে সকল ইউজারদের জন্য প্রিমিয়াম সার্ভিসসমূহ সম্পূর্ণ ফ্রি (Free) রাখা হয়েছে!
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {/* Auto Sign Copy Card */}
                  <div id="premium-service-101" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {globalSettings?.isAutoSignMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
            )}
                    {!(products.find(p => Number(p.id) === 101)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
            )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-orange-500 flex items-center gap-2">
                        <FileText className="w-6 h-6" />
                        অটো সাইন কপি
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">অরিজিনাল সাইন কপি পিডিএফ বের করুন</p>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(101);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-orange-500 rounded-full animate-spin" />
                                <Zap className="w-6 h-6 text-orange-500 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                          return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[250px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-emerald-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">সম্পন্ন হয়েছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার ফাইলটি এখন ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {order.resultFile && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'resultFile')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
            )}
                                    ফাইল ডাউনলোড করুন
                                  </button>
            )}
                                {order.successLink && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'successLink')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
            )}
                                    ফাইল ডাউনলোড করুন
                                  </button>
            )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 101])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন অর্ডার করুন
                                </button>
                              </div>
                          );
                        }
                        return (
                          <>
                            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex gap-3">
                              <div className="w-5 h-5 rounded-full bg-orange-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                                <span className="text-xs font-bold">i</span>
                              </div>
                              <div>
                                <p className="text-sm font-bold text-slate-800">নতুন সার্চে ৳{calculatePrice(products.find(p => Number(p.id) === 101)?.price ?? 60, products.find(p => Number(p.id) === 101)).toFixed(2)} কাটা হবে।</p>
                                <p className="text-xs text-slate-600">হিস্ট্রি থেকে পুনরায় দেখা সম্পূর্ণ ফ্রি!</p>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">এনআইডি নম্বর (১০, ১২ বা ১৭ ডিজিট)</label>
                              <input 
                                type="text" 
                                value={autoSignNid || ''}
                                onChange={(e) => setAutoSignNid(e.target.value)}
                                placeholder="1234567890"
                                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none transition-all"
                              />
                            </div>

                            <button 
                              onClick={async () => {
                                if (globalSettings?.isAutoSignApiActive) {
                                  // API Mode
                                  setIsPlacingOrder(true);
                                  try {
                                    const p101 = products.find(p => Number(p.id) === 101);
                                    const price = calculatePrice(p101?.price ?? 60, p101);
                                    if (userProfile.balance < price) {
                                      alert('Insufficient balance!');
                                      setIsPlacingOrder(false);
                                      return;
                                    }
                                    
                                    const response = await fetch('/api/service/auto-sign', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        nid: autoSignNid,
                                        apiKey: globalSettings.autoSignApiKey || 'mock-key' 
                                      })
                                    });
                                    
                                    const result = await response.json();
                                    handleProviderRateSignal(101, result);
                                    if (result.success) {
                                      // Deduct balance and create completed order
                                      await handlePlacePremiumOrder(101, `NID: ${autoSignNid}\n\nAPI Result:\n${JSON.stringify(result.data, null, 2)}`);
                                      setAutoSignNid('');
                                      alert('Auto Sign Copy generated successfully via API!');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error) {
                                    alert('Failed to connect to API');
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  // Manual Mode
                                  const success = await handlePlacePremiumOrder(101, `NID: ${autoSignNid}`);
                                  if (success) setAutoSignNid('');
                                }
                              }}
                              disabled={!autoSignNid || isPlacingOrder || !(products.find(p => Number(p.id) === 101)?.isActive ?? true) || globalSettings?.isAutoSignMaintenance}
                              className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                              <ShoppingCart className="w-5 h-5" />
                              অর্ডার করুন (৳{calculatePrice(products.find(p => Number(p.id) === 101)?.price ?? 60, products.find(p => Number(p.id) === 101)).toFixed(2)})
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  <div id="premium-service-102" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {globalSettings?.isInfoVerifyMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
            )}
                    {!(products.find(p => Number(p.id) === 102)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
            )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-emerald-600 flex items-center gap-2 border-b-2 border-emerald-500 pb-2 w-fit">
                        <Search className="w-6 h-6" />
                        তথ্য যাচাই / Biometric Checker
                      </h3>
                      <p className="text-sm text-slate-500 mt-3">বায়োমেট্রিক চেকার, এনআইডি, জন্ম নিবন্ধন বা মোবাইল নম্বরের তথ্য যাচাই</p>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(102);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[350px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-emerald-600 rounded-full animate-spin" />
                                <Search className="w-6 h-6 text-emerald-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-emerald-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">যাচাই সম্পন্ন!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার ফলাফলটি এখন দেখার জন্য প্রস্তুত।</p>
                                </div>
                                {order.note && (
                                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 w-full text-left">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Result Summary</p>
                                    <p className="text-xs font-bold text-slate-700">{order.note}</p>
                                  </div>
            )}
                                {order.resultFile && (
                                  <div className="flex flex-col w-full gap-2 mt-2">
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'resultFile')}
                                      disabled={downloadingOrderId === order.id}
                                      className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      ফাইল দেখুন / ডাউনলোড
                                    </button>
                                  </div>
            )}
                                {order.successLink && (
                                  <div className="flex w-full gap-2 mt-2">
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'successLink')}
                                      disabled={downloadingOrderId === order.id}
                                      className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      ডাউনলোড করুন
                                    </button>
                                    {!order.isCopyExpired ? (
                                       <button 
                                         onClick={() => handleCopyOrderLink(order)}
                                         className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all cursor-pointer"

                                         title="Copy Link (One-Time Copy Limit)"
                                       >
                                         <Copy className="w-5 h-5" />
                                       </button>
                                     ) : (
                                       <button 
                                         disabled
                                         className="p-3 bg-slate-200 text-slate-400 rounded-xl cursor-not-allowed flex items-center justify-center"

                                         title="Already Copied & Locked (One-Time Limit)"
                                       >
                                         <Lock className="w-5 h-5 text-slate-400" />
                                       </button>

            )}
                                  </div>
            )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 102])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন যাচাই করুন
                                </button>
                              </div>
                          );
                        }
                        return (
                          <>
                            <div className="bg-emerald-50/50 border border-emerald-100 rounded-lg p-4 flex gap-3">
                              <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                                <span className="text-xs font-bold italic">i</span>
                              </div>
                              <div>
                                <p className="text-sm font-bold text-slate-700">
                                  প্রতিটি যাচাইয়ের জন্য ৳{calculatePrice(products.find(p => Number(p.id) === 102)?.options?.find((opt: any) => opt.name === infoCategory)?.price || products.find(p => Number(p.id) === 102)?.price || 0, products.find(p => Number(p.id) === 102)).toFixed(2)} কাটা হবে।
                                </p>
                              </div>
                            </div>

                            <div className="space-y-4">
                              <div className="space-y-2">
                                <label className="block text-sm font-bold text-slate-700">ক্যাটাগরি</label>
                                <select 
                                  value={infoCategory || ''}
                                  onChange={(e) => setInfoCategory(e.target.value)}
                                  className="w-full border border-emerald-500 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white"
                                >
                                  {products.find(p => Number(p.id) === 102)?.options?.map((opt: any) => (
                                    <option key={opt.name} value={opt.name}>{opt.name}</option>
                                  )) || (
                                    <>
                                      <option>Biometric Checker</option>
                                      <option>NID/PIN</option>
                                      <option>Birth (BRN)</option>
                                      <option>Mobile Number</option>
                                      <option>Form Number</option>
                                    </>
            )}
                                </select>
                              </div>

                              <div className="space-y-2">
                                <label className="block text-sm font-bold text-slate-700">
                                  Phone Number (phone) <span className="text-red-500">*</span>
                                </label>
                                <input 
                                  type="tel" 
                                  value={infoPhone || ''}
                                  onChange={(e) => setInfoPhone(e.target.value)}
                                  placeholder="01XXXXXXXXX"
                                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all font-mono"
                                />
                              </div>

                              {infoCategory !== 'Biometric Checker' && infoCategory !== 'Mobile Number' && (
                                <div className="space-y-2">
                                  <label className="block text-sm font-bold text-slate-700">নম্বর / তথ্য ইনপুট দিন <span className="text-red-500">*</span></label>
                                  <input 
                                    type="text" 
                                    value={infoNumber || ''}
                                    onChange={(e) => setInfoNumber(e.target.value)}
                                    placeholder="NID / BRN / Form নম্বর লিখুন..."
                                    className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all"
                                  />
                                </div>
                              )}

                              <div className="space-y-2">
                                <label className="block text-sm font-bold text-slate-700">
                                  জন্ম তারিখ (YYYY-MM-DD)
                                </label>
                                <input 
                                  type="text" 
                                  value={infoDob || ''}
                                  onChange={(e) => setInfoDob(e.target.value)}
                                  placeholder="যেমন: 2000-01-01"
                                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all font-mono"
                                />
                              </div>
                            </div>

                            <button 
                              onClick={async () => {
                                const isPhoneOnly = infoCategory === 'Biometric Checker' || infoCategory === 'Mobile Number';
                                const trimmedPhone = infoPhone.trim();
                                const trimmedNumber = isPhoneOnly ? trimmedPhone : (infoNumber.trim() || trimmedPhone);
                                const trimmedDob = infoDob.trim();
                                if (globalSettings?.isInfoVerifyApiActive) {
                                  // API Mode
                                  setIsPlacingOrder(true);
                                  try {
                                    const p102 = products.find(p => Number(p.id) === 102);
                                    const price = calculatePrice(p102?.options?.find((opt: any) => opt.name === infoCategory)?.price || p102?.price || 0, p102);
                                    if (userProfile.balance < price) {
                                      alert('Insufficient balance!');
                                      setIsPlacingOrder(false);
                                      return;
                                    }
                                    
                                    const response = await fetch('/api/service/info-verify', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        category: infoCategory,
                                        number: trimmedNumber,
                                        phone: trimmedPhone,
                                        dob: trimmedDob,
                                        apiKey: (globalSettings.infoVerifyApiKey || '').trim(),
                                        apiUrl: (globalSettings.infoVerifyApiUrl || '').trim(),
                                        isTokenBased: globalSettings.isInfoVerifyTokenBased,
                                        tokenUrl: (globalSettings.infoVerifyTokenUrl || '').trim()
                                      })
                                    });
                                    
                                    const rawResponseText = await response.text();
                                    let result: any = null;
                                    try {
                                      result = JSON.parse(rawResponseText);
                                    } catch {
                                      alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                      return;
                                    }
                                    handleProviderRateSignal(102, result);
                                    if (result.success) {
                                      const pdfUrl = result.data?.pdfUrl || result.data?.documentUrl || (result.data?.details ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.details, null, 2))}` : '');
                                      if (pdfUrl) {
                                        setSuccessLink(pdfUrl);
                                      }
                                      const detailsStr = typeof result.data?.details === 'string'
                                        ? result.data.details
                                        : JSON.stringify(result.data?.details || result.data, null, 2);
                                      await handlePlacePremiumOrder(
                                        102,
                                        `Category: ${infoCategory}\nPhone: ${trimmedPhone}\n${trimmedDob ? `DOB: ${trimmedDob}\n` : ''}${!isPhoneOnly && infoNumber.trim() ? `Number: ${infoNumber.trim()}\n` : ''}\nAPI Result:\n${detailsStr}`,
                                        pdfUrl
                                          ? { resultFile: pdfUrl, status: 'completed' }
                                          : { status: 'completed' }
                                      );
                                      setInfoPhone('');
                                      setInfoNumber('');
                                      setInfoDob('');
                                      alert('Information & Biometric verified successfully via API!');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error: any) {
                                    alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  // Manual Mode
                                  const manualData = isPhoneOnly
                                    ? `Category: ${infoCategory}\nPhone: ${trimmedPhone}${trimmedDob ? `\nDOB: ${trimmedDob}` : ''}`
                                    : `Category: ${infoCategory}\nNumber: ${infoNumber.trim()}${trimmedPhone ? `\nPhone: ${trimmedPhone}` : ''}${trimmedDob ? `\nDOB: ${trimmedDob}` : ''}`;
                                  const success = await handlePlacePremiumOrder(102, manualData);
                                  if (success) {
                                    setInfoPhone('');
                                    setInfoNumber('');
                                    setInfoDob('');
                                  }
                                }
                              }}
                              disabled={!(infoCategory === 'Biometric Checker' || infoCategory === 'Mobile Number' ? infoPhone.trim() : infoNumber.trim()) || isPlacingOrder || !(products.find(p => Number(p.id) === 102)?.isActive ?? true) || globalSettings?.isInfoVerifyMaintenance}
                              className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
                            >
                              <Search className="w-5 h-5" />
                              তথ্য / বায়োমেট্রিক যাচাই করুন (৳{calculatePrice(products.find(p => Number(p.id) === 102)?.options?.find((opt: any) => opt.name === infoCategory)?.price || products.find(p => Number(p.id) === 102)?.price || 0, products.find(p => Number(p.id) === 102)).toFixed(2)})
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Photo Extraction Card */}
                  <div id="premium-service-103" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {globalSettings?.isServerCopyMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
            )}
                    {!(products.find(p => Number(p.id) === 103)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
            )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-blue-600 flex items-center gap-2">
                        <Search className="w-6 h-6" />
                        তথ্য খুঁজুন
                      </h3>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(103);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-blue-600 rounded-full animate-spin" />
                                <Search className="w-6 h-6 text-blue-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           const cardServerCopyData = extractServerCopyDataFromOrder(order);
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[280px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-blue-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">তথ্য পাওয়া গেছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার সার্ভার কপি ফাইলটি এখন প্রিভিউ ও ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {(order.resultFile || cardServerCopyData) && (
                                  <div className="flex flex-col w-full gap-2 mt-2">
                                    {cardServerCopyData && (
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'view')}
                                        className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 cursor-pointer"
                                      >
                                        <Eye className="w-5 h-5" />
                                        সার্ভার কপি দেখুন ও প্রিন্ট করুন
                                      </button>
                                    )}
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'resultFile')}
                                      disabled={downloadingOrderId === order.id}
                                      className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-blue-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      {cardServerCopyData ? 'মূল PDF ডাউনলোড করুন' : 'ফাইল ডাউনলোড করুন'}
                                    </button>
                                  </div>
            )}
                                {order.successLink && (
                                  <div className="flex w-full gap-2 mt-2">
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'successLink')}
                                      disabled={downloadingOrderId === order.id}
                                      className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      ডাউনলোড করুন
                                    </button>
                                    {!order.isCopyExpired ? (
                                       <button 
                                         onClick={() => handleCopyOrderLink(order)}
                                         className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all cursor-pointer"

                                         title="Copy Link (One-Time Copy Limit)"
                                       >
                                         <Copy className="w-5 h-5" />
                                       </button>
                                     ) : (
                                       <button 
                                         disabled
                                         className="p-3 bg-slate-200 text-slate-400 rounded-xl cursor-not-allowed flex items-center justify-center"

                                         title="Already Copied & Locked (One-Time Limit)"
                                       >
                                         <Lock className="w-5 h-5 text-slate-400" />
                                       </button>

            )}
                                  </div>
            )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 103])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন অর্ডার করুন
                                </button>
                              </div>
                          );
                        }
                        return (
                          <>
                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">এনআইডি নম্বর (NID)</label>
                              <input 
                                type="text" 
                                value={photoNid || ''}
                                onChange={(e) => setPhotoNid(e.target.value)}
                                placeholder="যেমন: 1981493909"
                                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">জন্ম তারিখ (YYYY-MM-DD)</label>
                              <input 
                                type="text" 
                                value={photoDob || ''}
                                onChange={(e) => setPhotoDob(e.target.value)}
                                placeholder="যেমন: 2007-05-26"
                                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                              />
                            </div>

                            <button 
                              onClick={async () => {
                                if (globalSettings?.isServerCopyApiActive) {
                                  // API Mode
                                  setIsPlacingOrder(true);
                                  try {
                                    const p103 = products.find(p => Number(p.id) === 103);
                                    const price = calculatePrice(p103?.price ?? 85, p103);
                                    if (userProfile.balance < price) {
                                      alert('Insufficient balance!');
                                      setIsPlacingOrder(false);
                                      return;
                                    }
                                    
                                    const response = await fetch('/api/service/server-copy', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        nid: photoNid.trim(),
                                        dob: photoDob.trim(),
                                        apiKey: (globalSettings.serverCopyApiKey || '').trim(),
                                        apiUrl: (globalSettings.serverCopyApiUrl || '').trim(),
                                        isTokenBased: globalSettings.isServerCopyTokenBased,
                                        tokenUrl: (globalSettings.serverCopyTokenUrl || '').trim()
                                      })
                                    });
                                    
                                    const rawResponseText = await response.text();
                                    let result: any = null;
                                    try {
                                      result = JSON.parse(rawResponseText);
                                    } catch {
                                      alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                      return;
                                    }
                                    handleProviderRateSignal(103, result);
                                    if (result.success) {
                                      const pdfUrl = result.data?.pdfUrl || result.data?.documentUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                      if (pdfUrl) {
                                        setSuccessLink(pdfUrl);
                                      }
                                      const safeSummaryData = stripLargeStrings(result.data);
                                      const orderText = `NID: ${photoNid.trim()}\nDOB: ${photoDob.trim()}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                      const createdOrderId = await handlePlacePremiumOrder(
                                        103,
                                        orderText,
                                        pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                      );
                                      const scOrderObj: Order = {
                                        id: typeof createdOrderId === 'string' ? createdOrderId : `sc_${photoNid.trim()}`,
                                        uid: userProfile.uid,
                                        userEmail: userProfile.email,
                                        serviceId: 103,
                                        serviceTitle: 'তথ্য খুঁজুন / সার্ভার কপি',
                                        status: 'completed',
                                        data: orderText,
                                        resultFile: pdfUrl || undefined,
                                        price: price,
                                        createdAt: null
                                      };
                                      const parsedServerCopy = extractServerCopyDataFromOrder(scOrderObj);
                                      if (parsedServerCopy && !pdfUrl.startsWith('data:application/pdf')) {
                                        setPreviewModal({
                                          order: scOrderObj,
                                          url: '',
                                          title: 'এনআইডি সার্ভার কপি',
                                          isOneTime: false,
                                          isImage: false,
                                          nidData: null,
                                          tinData: null,
                                          serverCopyData: parsedServerCopy,
                                          autoDownload: false
                                        });
                                      }
                                      setPhotoNid('');
                                      setPhotoDob('');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error: any) {
                                    alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  // Manual Mode
                                  const success = await handlePlacePremiumOrder(103, `NID: ${photoNid}\nDOB: ${photoDob}`);
                                  if (success) {
                                    setPhotoNid('');
                                    setPhotoDob('');
                                  }
                                }
                              }}
                              disabled={!photoNid || !photoDob || isPlacingOrder || !(products.find(p => Number(p.id) === 103)?.isActive ?? true) || globalSettings?.isServerCopyMaintenance}
                              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg shadow-blue-500/20"
                            >
                              <Edit3 className="w-5 h-5" />
                              ছবি বের করুন (চার্জ ৳{calculatePrice(products.find(p => Number(p.id) === 103)?.price ?? 85, products.find(p => Number(p.id) === 103))})
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Auto NID Card */}
                  <div id="premium-service-104" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {globalSettings?.isAutoNidMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
            )}
                    {!(products.find(p => Number(p.id) === 104)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
            )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-purple-600 flex items-center gap-2">
                        <CreditCard className="w-6 h-6" />
                        অটো এনআইডি
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">অটোমেটিক এনআইডি কার্ড মেকার</p>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(104);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-purple-600 rounded-full animate-spin" />
                                <CreditCard className="w-6 h-6 text-purple-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           const cardNidData = extractNidDataFromOrder(order);
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[280px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-purple-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">কার্ড প্রস্তুত!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার এনআইডি ফাইলটি এখন ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {(order.resultFile || cardNidData) && (
                                  <div className="flex flex-col w-full gap-2 mt-2">
                                    {cardNidData && (
                                      <button 
                                        onClick={() => handleSecureDownload(order, 'view')}
                                        className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 cursor-pointer"
                                      >
                                        <Eye className="w-5 h-5" />
                                        কার্ড দেখুন ও প্রিন্ট করুন
                                      </button>
                                    )}
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'resultFile')}
                                      disabled={downloadingOrderId === order.id}
                                      className="w-full flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-purple-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      {cardNidData ? 'মূল PDF ডাউনলোড করুন' : 'ডাউনলোড করুন'}
                                    </button>
                                  </div>
            )}
                                {order.successLink && (
                                  <div className="flex w-full gap-2 mt-2">
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'successLink')}
                                      disabled={downloadingOrderId === order.id}
                                      className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
            )}
                                      ডাউনলোড করুন
                                    </button>
                                    {!order.isCopyExpired ? (
                                       <button 
                                         onClick={() => handleCopyOrderLink(order)}
                                         className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all cursor-pointer"

                                         title="Copy Link (One-Time Copy Limit)"
                                       >
                                         <Copy className="w-5 h-5" />
                                       </button>
                                     ) : (
                                       <button 
                                         disabled
                                         className="p-3 bg-slate-200 text-slate-400 rounded-xl cursor-not-allowed flex items-center justify-center"

                                         title="Already Copied & Locked (One-Time Limit)"
                                       >
                                         <Lock className="w-5 h-5 text-slate-400" />
                                       </button>

            )}
                                  </div>
            )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 104])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন অর্ডার করুন
                                </button>
                              </div>
                          );
                        }
                        return (
                          <>
                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">এনআইডি নম্বর</label>
                              <input 
                                type="text" 
                                value={autoNidNumber || ''}
                                onChange={(e) => setAutoNidNumber(e.target.value)}
                                placeholder="1234567890"
                                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
                              />
                            </div>
                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">জন্ম তারিখ (YYYY-MM-DD)</label>
                              <input 
                                type="text" 
                                value={autoNidDob || ''}
                                onChange={(e) => setAutoNidDob(e.target.value)}
                                placeholder="2000-01-01"
                                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-slate-800 focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
                              />
                            </div>
                            <button 
                              onClick={async () => {
                                if (globalSettings?.isAutoNidApiActive) {
                                  setIsPlacingOrder(true);
                                  try {
                                    const p104 = products.find(p => Number(p.id) === 104);
                                    const price = calculatePrice(p104?.price ?? 100, p104);
                                    if (userProfile.balance < price) {
                                      alert('Insufficient balance!');
                                      setIsPlacingOrder(false);
                                      return;
                                    }
                                    
                                    const response = await fetch('/api/service/auto-nid', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        nid: autoNidNumber,
                                        dob: autoNidDob,
                                        apiKey: globalSettings.autoNidApiKey || '',
                                        apiUrl: globalSettings.autoNidApiUrl || '',
                                        isTokenBased: globalSettings.isAutoNidTokenBased,
                                        tokenUrl: globalSettings.autoNidTokenUrl
                                      })
                                    });
                                    
                                    const rawResponseText = await response.text();
                                    let result: any = null;
                                    try {
                                      result = JSON.parse(rawResponseText);
                                    } catch {
                                      alert(`API Error (${response.status}): Server returned an invalid response. Please check your deployment/backend.`);
                                      return;
                                    }
                                    handleProviderRateSignal(104, result);
                                    if (result.success) {
                                      const pdfUrl = result.data?.pdfUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                      if (pdfUrl) {
                                        setSuccessLink(pdfUrl);
                                      }
                                      const orderText = `NID: ${autoNidNumber}\nDOB: ${autoNidDob}\n\nAPI Result:\n${JSON.stringify(result.data, null, 2)}`;
                                      const createdOrderId = await handlePlacePremiumOrder(
                                        104,
                                        orderText,
                                        pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                      );
                                      const parsedNid = extractNidDataFromOrder({
                                        id: typeof createdOrderId === 'string' ? createdOrderId : 'new',
                                        uid: userProfile.uid,
                                        userEmail: userProfile.email,
                                        serviceId: 104,
                                        serviceTitle: 'অটো এনআইডি',
                                        status: 'completed',
                                        data: orderText,
                                        resultFile: pdfUrl || undefined,
                                        price: price,
                                        createdAt: null
                                      });
                                      if (parsedNid) {
                                        setPreviewModal({
                                          order: {
                                            id: typeof createdOrderId === 'string' ? createdOrderId : `nid_${autoNidNumber}`,
                                            uid: userProfile.uid,
                                            userEmail: userProfile.email,
                                            serviceId: 104,
                                            serviceTitle: 'অটো এনআইডি',
                                            status: 'completed',
                                            data: orderText,
                                            resultFile: pdfUrl || undefined,
                                            price: price,
                                            createdAt: null
                                          },
                                          url: '',
                                          title: 'অটো এনআইডি কার্ড',
                                          isOneTime: false,
                                          isImage: false,
                                          nidData: parsedNid,
                                          autoDownload: false
                                        });
                                      }
                                      setAutoNidNumber('');
                                      setAutoNidDob('');
                                      alert('Auto NID generated successfully via API!');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error: any) {
                                    alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  const success = await handlePlacePremiumOrder(104, `NID: ${autoNidNumber}\nDOB: ${autoNidDob}`);
                                  if (success) {
                                    setAutoNidNumber('');
                                    setAutoNidDob('');
                                  }
                                }
                              }}
                              disabled={!autoNidNumber || !autoNidDob || isPlacingOrder || !(products.find(p => Number(p.id) === 104)?.isActive ?? true) || globalSettings?.isAutoNidMaintenance}
                              className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                              <CreditCard className="w-5 h-5" />
                              অর্ডার করুন (৳{calculatePrice(products.find(p => Number(p.id) === 104)?.price ?? 100, products.find(p => Number(p.id) === 104))})
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Smart Voter Search Card */}
                  <div id="premium-service-105" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {!(products.find(p => Number(p.id) === 105)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
            )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-teal-600 flex items-center gap-2">
                        <UserCheck className="w-6 h-6" />
                        স্মার্ট ভোটার অনুসন্ধান
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">ভোটার তথ্য ও ফাইল অনুসন্ধান করুন</p>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(105);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-teal-600 rounded-full animate-spin" />
                                <Search className="w-6 h-6 text-teal-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[250px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-teal-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-teal-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">সম্পন্ন হয়েছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার ফাইলটি এখন ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {order.resultFile && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'resultFile')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-teal-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
            )}
                                    ফাইল ডাউনলোড করুন
                                  </button>
            )}
                                {order.successLink && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'successLink')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
            )}
                                    ডাউনলোড করুন
                                  </button>
            )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 105])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন করে অনুসন্ধান করুন
                                </button>
                              </div>
                           );
                        }
                        return (
                          <div className="flex flex-col items-center justify-center py-8 space-y-4">
                            <UserCheck className="w-12 h-12 text-teal-500 mb-2" />
                            <p className="text-center text-sm text-slate-600">ভোটার তথ্য অনুসন্ধানের জন্য ফরমটি পূরণ করুন।</p>
                            <button 
                              onClick={() => setSmartVoterModalOpen(true)}
                              disabled={!(products.find(p => Number(p.id) === 105)?.isActive ?? true)}
                              className="w-full bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
                            >
                              <Search className="w-5 h-5" />
                              অনুসন্ধান করুন (৳{calculatePrice(products.find(p => Number(p.id) === 105)?.price ?? 50, products.find(p => Number(p.id) === 105))})
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Voter List Download Card */}
                  <div id="premium-service-111" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {!(products.find(p => Number(p.id) === 111)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-200">
                      <h3 className="text-xl font-bold text-indigo-600 flex items-center gap-2">
                        <FileSearch className="w-6 h-6" />
                        ভোটার লিস্ট ডাউনলোড
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">আসন বা ভোটার এলাকার নাম লিখে সরাসরি ভোটার লিস্ট PDF ডাউনলোড করুন।</p>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(111);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[300px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-indigo-600 rounded-full animate-spin" />
                                <FileSearch className="w-6 h-6 text-indigo-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[250px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-indigo-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-indigo-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">সম্পন্ন হয়েছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার ভোটার লিস্ট PDF ফাইলটি ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {order.resultFile && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'resultFile')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    ফাইল ডাউনলোড করুন
                                  </button>
                                )}
                                {order.successLink && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'successLink')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    ডাউনলোড করুন
                                  </button>
                                )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 111])}
                                  className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন করে ডাউনলোড করুন
                                </button>
                              </div>
                           );
                        }
                        return (
                          <>
                            <div className="space-y-2">
                              <label className="block text-sm font-bold text-slate-700">আসন বা ভোটার এলাকার নাম *</label>
                              <div className="relative">
                                <MapPin className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-400" />
                                <input 
                                  type="text" 
                                  value={voterAreaInput || ''}
                                  onChange={(e) => setVoterAreaInput(e.target.value)}
                                  placeholder="যেমন: ঢাকা-২, কুমিল্লা-৭"
                                  className="w-full border border-slate-300 rounded-lg pl-11 pr-4 py-3 text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                                />
                              </div>
                              <p className="text-[11px] text-slate-500 mt-1">সঠিক বাংলা বানানে আসনের নাম লিখুন (উদাহরণ: ঢাকা-৭, ঢাকা-২, কুমিল্লা-৭)।</p>
                            </div>

                            <button 
                              onClick={async () => {
                                if (!voterAreaInput.trim()) {
                                  alert('দয়া করে আসন বা ভোটার এলাকার নাম লিখুন।');
                                  return;
                                }
                                if (globalSettings?.isVoterListApiActive) {
                                  setIsPlacingOrder(true);
                                  try {
                                    const p111 = products.find(p => Number(p.id) === 111);
                                    const price = calculatePrice(p111?.price ?? 50, p111);
                                    if (userProfile.balance < price) {
                                      alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                      setIsPlacingOrder(false);
                                      return;
                                    }

                                    const response = await fetch('/api/service/voter-list', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        areaName: voterAreaInput.trim(),
                                        apiKey: (globalSettings.voterListApiKey || '').trim(),
                                        apiUrl: (globalSettings.voterListApiUrl || '').trim(),
                                        isTokenBased: globalSettings.isVoterListTokenBased,
                                        tokenUrl: (globalSettings.voterListTokenUrl || '').trim()
                                      })
                                    });

                                    const rawResponseText = await response.text();
                                    let result: any = null;
                                    try {
                                      result = JSON.parse(rawResponseText);
                                    } catch {
                                      alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                      return;
                                    }
                                    handleProviderRateSignal(111, result);
                                    if (result.success) {
                                      const pdfUrl = result.data?.pdfUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                      if (pdfUrl) {
                                        setSuccessLink(pdfUrl);
                                      }
                                      const safeSummaryData = stripLargeStrings(result.data);
                                      const orderText = `আসন/এলাকা: ${voterAreaInput.trim()}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                      await handlePlacePremiumOrder(
                                        111,
                                        orderText,
                                        pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                      );
                                      setVoterAreaInput('');
                                      alert('ভোটার লিস্ট সফলভাবে ডাউনলোড করা হয়েছে!');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error: any) {
                                    alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  const success = await handlePlacePremiumOrder(111, `আসন/এলাকা: ${voterAreaInput}`);
                                  if (success) {
                                    setVoterAreaInput('');
                                  }
                                }
                              }}
                              disabled={!voterAreaInput.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 111)?.isActive ?? true) || globalSettings?.isVoterListMaintenance}
                              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-indigo-500/20"
                            >
                              {isPlacingOrder ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                <Search className="w-5 h-5" />
                              )}
                              ভোটার লিস্ট খুঁজুন (৳{calculatePrice(products.find(p => Number(p.id) === 111)?.price ?? 50, products.find(p => Number(p.id) === 111))})
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* TIN Certificate API Card */}
                  <div id="premium-service-112" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                    {!(products.find(p => Number(p.id) === 112)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xl font-bold text-orange-600 flex items-center gap-2">
                          <FileText className="w-6 h-6" />
                          TIN Certificate
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">১২ সংখ্যার TIN নম্বর দিয়ে সরাসরি টিন সার্টিফিকেট / তথ্য সংগ্রহ করুন।</p>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 border border-orange-200 whitespace-nowrap">
                        ৳{calculatePrice(products.find(p => Number(p.id) === 112)?.price ?? 50, products.find(p => Number(p.id) === 112))}
                      </span>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(112);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[250px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-orange-600 rounded-full animate-spin" />
                                <FileText className="w-6 h-6 text-orange-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার TIN সার্টিফিকেট অর্ডারটি যাচাই করা হচ্ছে। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[250px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-orange-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-orange-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">সম্পন্ন হয়েছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার TIN সার্টিফিকেট ফাইলটি ডাউনলোডের জন্য প্রস্তুত।</p>
                                </div>
                                {(order.resultFile || order.successLink) && (
                                  <div className="w-full space-y-2">
                                    <button 
                                      onClick={() => handleSecureDownload(order, 'view')}
                                      className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 px-4 rounded-xl transition-all cursor-pointer"
                                    >
                                      <Eye className="w-4 h-4" />
                                      সার্টিফিকেট দেখুন
                                    </button>
                                    <button 
                                      onClick={() => handleSecureDownload(order, order.resultFile ? 'resultFile' : 'successLink')}
                                      disabled={downloadingOrderId === order.id}
                                      className="w-full flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      {downloadingOrderId === order.id ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                      ) : (
                                        <Download className="w-5 h-5" />
                                      )}
                                      ফাইল ডাউনলোড করুন
                                    </button>
                                  </div>
                                )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 112])}
                                  className="text-xs font-bold text-slate-400 hover:text-orange-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন করে ডাউনলোড করুন
                                </button>
                              </div>
                           );
                        }
                        return (
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                                TAXPAYER IDENTIFICATION NUMBER (TIN) <span className="text-red-500">*</span>
                              </label>
                              <input 
                                type="text" 
                                value={tinCertInput || ''}
                                onChange={(e) => setTinCertInput(e.target.value)}
                                placeholder="e.g. 828652666683"
                                className="w-full min-w-0 border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none transition-all font-mono text-sm"
                              />
                            </div>
                            <button 
                              onClick={async () => {
                                const cleanTin = tinCertInput.trim();
                                if (!cleanTin) {
                                  alert('দয়া করে আপনার TIN নম্বর লিখুন।');
                                  return;
                                }
                                if (globalSettings?.isTinCertApiActive) {
                                  setIsPlacingOrder(true);
                                  try {
                                    const p112 = products.find(p => Number(p.id) === 112);
                                    const price = calculatePrice(p112?.price ?? 50, p112);
                                    if (userProfile.balance < price) {
                                      alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                      setIsPlacingOrder(false);
                                      return;
                                    }

                                    const response = await fetch('/api/service/tin-certificate', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ 
                                        tin: cleanTin,
                                        apiKey: (globalSettings.tinCertApiKey || '').trim(),
                                        apiUrl: (globalSettings.tinCertApiUrl || '').trim(),
                                        isTokenBased: globalSettings.isTinCertTokenBased,
                                        tokenUrl: (globalSettings.tinCertTokenUrl || '').trim()
                                      })
                                    });

                                    const rawResponseText = await response.text();
                                    let result: any = null;
                                    try {
                                      result = JSON.parse(rawResponseText);
                                    } catch {
                                      alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                      return;
                                    }
                                    handleProviderRateSignal(112, result);
                                    if (result.success) {
                                      const pdfUrl = result.data?.pdfUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                      if (pdfUrl) {
                                        setSuccessLink(pdfUrl);
                                      }
                                      const safeSummaryData = stripLargeStrings(result.data);
                                      const orderText = `TIN Number: ${cleanTin}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                      const createdOrderId = await handlePlacePremiumOrder(
                                        112,
                                        orderText,
                                        pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                      );
                                      const tinOrderObj: Order = {
                                        id: typeof createdOrderId === 'string' ? createdOrderId : `tin_${cleanTin}`,
                                        uid: userProfile.uid,
                                        userEmail: userProfile.email,
                                        serviceId: 112,
                                        serviceTitle: 'টিন সার্টিফিকেট (TIN)',
                                        status: 'completed',
                                        data: orderText,
                                        resultFile: pdfUrl || undefined,
                                        price: price,
                                        createdAt: null
                                      };
                                      const parsedTin = extractTinDataFromOrder(tinOrderObj);
                                      if (parsedTin && !pdfUrl.startsWith('data:application/pdf')) {
                                        setPreviewModal({
                                          order: tinOrderObj,
                                          url: '',
                                          title: 'টিন সার্টিফিকেট (TIN)',
                                          isOneTime: false,
                                          isImage: false,
                                          nidData: null,
                                          tinData: parsedTin,
                                          autoDownload: false
                                        });
                                      }
                                      setTinCertInput('');
                                    } else {
                                      alert(getSafeUserApiErrorMessage(result));
                                    }
                                  } catch (error: any) {
                                    alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                  } finally {
                                    setIsPlacingOrder(false);
                                  }
                                } else {
                                  const success = await handlePlacePremiumOrder(112, `TIN Number: ${cleanTin}`);
                                  if (success) {
                                    setTinCertInput('');
                                  }
                                }
                              }}
                              disabled={!tinCertInput.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 112)?.isActive ?? true) || globalSettings?.isTinCertMaintenance}
                              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-orange-500/20"
                            >
                              {isPlacingOrder ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                <CloudDownload className="w-5 h-5" />
                              )}
                              Fetch TIN Data (৳{calculatePrice(products.find(p => Number(p.id) === 112)?.price ?? 50, products.find(p => Number(p.id) === 112))})
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* NID User Pass Set Card */}
                  <div id="premium-service-113" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative lg:col-span-2 transition-all">
                    {!(products.find(p => Number(p.id) === 113)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xl font-bold text-purple-600 flex items-center gap-2">
                          <Lock className="w-6 h-6" />
                          NID User Pass Set
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">NID নম্বর, জন্ম তারিখ এবং Security Token দিয়ে ইউজার পাসওয়ার্ড সেট করুন।</p>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200 whitespace-nowrap">
                        ৳{calculatePrice(products.find(p => Number(p.id) === 113)?.price ?? 100, products.find(p => Number(p.id) === 113))}
                      </span>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(113);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-purple-600 rounded-full animate-spin" />
                                <Lock className="w-6 h-6 text-purple-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার NID User Pass Set অনুরোধটি প্রক্রিয়াধীন। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                           return (
                             <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px] animate-in fade-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center mb-2">
                                  <CheckCircle2 className="w-8 h-8 text-purple-600" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-lg font-bold text-slate-900 uppercase">সম্পন্ন হয়েছে!</h4>
                                  <p className="text-xs text-slate-500 font-medium">আপনার NID User Pass Set অনুরোধ সফলভাবে সম্পন্ন হয়েছে।</p>
                                </div>
                                {order.resultFile && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'resultFile')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full max-w-sm flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-purple-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    ফাইল / ফলাফল ডাউনলোড করুন
                                  </button>
                                )}
                                {order.successLink && (
                                  <button 
                                    onClick={() => handleSecureDownload(order, 'successLink')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full max-w-sm flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-purple-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    ডাউনলোড করুন
                                  </button>
                                )}
                                <button 
                                  onClick={() => setDismissedCompletedServices(prev => [...prev, 113])}
                                  className="text-xs font-bold text-slate-400 hover:text-purple-600 transition-colors pt-2 underline underline-offset-4"
                                >
                                  নতুন করে সাবমিট করুন
                                </button>
                              </div>
                           );
                        }
                        return (
                          <div className="space-y-5">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  NID Number (nid) <span className="text-red-500">*</span>
                                </label>
                                <input 
                                  type="text" 
                                  value={nidPassNid || ''}
                                  onChange={(e) => setNidPassNid(e.target.value)}
                                  placeholder="10 or 17 digit NID"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all text-sm"
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  Date of Birth (dob) <span className="text-red-500">*</span>
                                </label>
                                <input 
                                  type="text" 
                                  value={nidPassDob || ''}
                                  onChange={(e) => setNidPassDob(e.target.value)}
                                  placeholder="YYYY-MM-DD"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all text-sm"
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  Security Token (token) <span className="text-red-500">*</span>
                                </label>
                                <input 
                                  type="text" 
                                  value={nidPassToken || ''}
                                  onChange={(e) => setNidPassToken(e.target.value)}
                                  placeholder="Bearer / Session Token"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all text-sm"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                              <p className="text-xs font-bold text-slate-500">
                                Wallet deduction: <span className="text-slate-800">৳{calculatePrice(products.find(p => Number(p.id) === 113)?.price ?? 100, products.find(p => Number(p.id) === 113))}</span>
                              </p>
                              <button 
                                onClick={async () => {
                                  const cleanNid = nidPassNid.trim();
                                  const cleanDob = nidPassDob.trim();
                                  const cleanToken = nidPassToken.trim();
                                  if (!cleanNid || !cleanDob || !cleanToken) {
                                    alert('দয়া করে NID Number, Date of Birth এবং Security Token দিন।');
                                    return;
                                  }
                                  if (globalSettings?.isNidPassSetApiActive) {
                                    setIsPlacingOrder(true);
                                    try {
                                      const p113 = products.find(p => Number(p.id) === 113);
                                      const price = calculatePrice(p113?.price ?? 100, p113);
                                      if (userProfile.balance < price) {
                                        alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                        setIsPlacingOrder(false);
                                        return;
                                      }

                                      const response = await fetch('/api/service/nid-pass-set', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ 
                                          nid: cleanNid,
                                          dob: cleanDob,
                                          token: cleanToken,
                                          apiKey: (globalSettings.nidPassSetApiKey || '').trim(),
                                          apiUrl: (globalSettings.nidPassSetApiUrl || '').trim(),
                                          isTokenBased: globalSettings.isNidPassSetTokenBased,
                                          tokenUrl: (globalSettings.nidPassSetTokenUrl || '').trim()
                                        })
                                      });

                                      const rawResponseText = await response.text();
                                      let result: any = null;
                                      try {
                                        result = JSON.parse(rawResponseText);
                                      } catch {
                                        alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                        return;
                                      }
                                      handleProviderRateSignal(113, result);
                                      if (result.success) {
                                        const pdfUrl = result.data?.pdfUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                        if (pdfUrl) {
                                          setSuccessLink(pdfUrl);
                                        }
                                        const safeSummaryData = stripLargeStrings(result.data);
                                        const orderText = `NID: ${cleanNid}\nDOB: ${cleanDob}\nToken: ${cleanToken}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                        await handlePlacePremiumOrder(
                                          113,
                                          orderText,
                                          pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                        );
                                        setNidPassNid('');
                                        setNidPassDob('');
                                        setNidPassToken('');
                                        alert('NID User Pass Set সফলভাবে সম্পন্ন হয়েছে!');
                                      } else {
                                        alert(getSafeUserApiErrorMessage(result));
                                      }
                                    } catch (error: any) {
                                      alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                    } finally {
                                      setIsPlacingOrder(false);
                                    }
                                  } else {
                                    const success = await handlePlacePremiumOrder(113, `NID: ${cleanNid}\nDOB: ${cleanDob}\nToken: ${cleanToken}`);
                                    if (success) {
                                      setNidPassNid('');
                                      setNidPassDob('');
                                      setNidPassToken('');
                                    }
                                  }
                                }}
                                disabled={!nidPassNid.trim() || !nidPassDob.trim() || !nidPassToken.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 113)?.isActive ?? true) || globalSettings?.isNidPassSetMaintenance}
                                className="bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-purple-500/20 whitespace-nowrap"
                              >
                                {isPlacingOrder ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Play className="w-4 h-4 fill-current" />
                                )}
                                Submit & Set Password
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Server Copy Official (NID Verify) Card */}
                  <div id="premium-service-114" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative lg:col-span-2 transition-all">
                    {globalSettings?.isNidVerifyMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
                    )}
                    {!(products.find(p => Number(p.id) === 114)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xl font-bold text-teal-600 flex items-center gap-2">
                          <FileText className="w-6 h-6" />
                          সার্ভার কপি (Server Copy)
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">NID নম্বর ও জন্ম তারিখ দিয়ে সরাসরি অফিশিয়াল সার্ভার কপি PDF বের করুন।</p>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap">
                        ৳{calculatePrice(products.find(p => Number(p.id) === 114)?.price ?? 35, products.find(p => Number(p.id) === 114))}
                      </span>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(114);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-teal-600 rounded-full animate-spin" />
                                <FileText className="w-6 h-6 text-teal-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার সার্ভার কপি অনুরোধটি প্রক্রিয়াধীন। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                          const cardServerCopyData = extractServerCopyDataFromOrder(order);
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px] animate-in fade-in zoom-in duration-300">
                              <div className="w-16 h-16 bg-teal-50 rounded-full flex items-center justify-center mb-2">
                                <CheckCircle2 className="w-8 h-8 text-teal-600" />
                              </div>
                              <div className="space-y-1">
                                <h4 className="text-lg font-bold text-slate-900 uppercase">সার্ভার কপি প্রস্তুত!</h4>
                                <p className="text-xs text-slate-500 font-medium">আপনার সার্ভার কপি ফাইলটি এখন প্রিভিউ ও ডাউনলোডের জন্য প্রস্তুত।</p>
                              </div>
                              {(order.resultFile || cardServerCopyData) && (
                                <div className="flex flex-col w-full max-w-sm gap-2 mt-2">
                                  {cardServerCopyData && (
                                    <button
                                      onClick={() => handleSecureDownload(order, 'view')}
                                      className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 cursor-pointer"
                                    >
                                      <Eye className="w-5 h-5" />
                                      সার্ভার কপি দেখুন ও প্রিন্ট করুন
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handleSecureDownload(order, 'resultFile')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-teal-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    {cardServerCopyData ? 'মূল PDF ডাউনলোড করুন' : 'ফাইল ডাউনলোড করুন'}
                                  </button>
                                </div>
                              )}
                              {order.successLink && (
                                <button
                                  onClick={() => handleSecureDownload(order, 'successLink')}
                                  disabled={downloadingOrderId === order.id}
                                  className="w-full max-w-sm flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-teal-500/20 disabled:opacity-50 cursor-pointer"
                                >
                                  {downloadingOrderId === order.id ? (
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                  ) : (
                                    <Download className="w-5 h-5" />
                                  )}
                                  ডাউনলোড করুন
                                </button>
                              )}
                              <button
                                onClick={() => setDismissedCompletedServices(prev => [...prev, 114])}
                                className="text-xs font-bold text-slate-400 hover:text-teal-600 transition-colors pt-2 underline underline-offset-4"
                              >
                                নতুন অর্ডার করুন
                              </button>
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-5">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  এনআইডি নম্বর (NID) <span className="text-red-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={nidVerifyNumber || ''}
                                  onChange={(e) => setNidVerifyNumber(e.target.value)}
                                  placeholder="যেমন: 4635487988 বা ১৭ সংখ্যার পিন"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all text-sm"
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  জন্ম তারিখ (YYYY-MM-DD) <span className="text-red-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={nidVerifyDob || ''}
                                  onChange={(e) => setNidVerifyDob(e.target.value)}
                                  placeholder="যেমন: 1995-05-26"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all text-sm"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                              <p className="text-xs font-bold text-slate-500">
                                চার্জ কাটা হবে: <span className="text-slate-800">৳{calculatePrice(products.find(p => Number(p.id) === 114)?.price ?? 35, products.find(p => Number(p.id) === 114))}</span>
                              </p>
                              <button
                                onClick={async () => {
                                  const cleanNid = nidVerifyNumber.trim();
                                  const cleanDob = nidVerifyDob.trim();
                                  if (!cleanNid || !cleanDob) {
                                    alert('দয়া করে এনআইডি নম্বর এবং জন্ম তারিখ (YYYY-MM-DD) দিন।');
                                    return;
                                  }
                                  if (globalSettings?.isNidVerifyApiActive) {
                                    setIsPlacingOrder(true);
                                    try {
                                      const p114 = products.find(p => Number(p.id) === 114);
                                      const price = calculatePrice(p114?.price ?? 35, p114);
                                      if (userProfile.balance < price) {
                                        alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                        setIsPlacingOrder(false);
                                        return;
                                      }

                                      const response = await fetch('/api/service/nid-verify', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          nid: cleanNid,
                                          dob: cleanDob,
                                          apiKey: (globalSettings.nidVerifyApiKey || '').trim(),
                                          apiUrl: (globalSettings.nidVerifyApiUrl || '').trim(),
                                          isTokenBased: globalSettings.isNidVerifyTokenBased,
                                          tokenUrl: (globalSettings.nidVerifyTokenUrl || '').trim()
                                        })
                                      });

                                      const rawResponseText = await response.text();
                                      let result: any = null;
                                      try {
                                        result = JSON.parse(rawResponseText);
                                      } catch {
                                        alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                        return;
                                      }
                                      handleProviderRateSignal(114, result);
                                      if (result.success) {
                                        const pdfUrl = result.data?.pdfUrl || result.data?.documentUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                        if (pdfUrl) {
                                          setSuccessLink(pdfUrl);
                                        }
                                        const safeSummaryData = stripLargeStrings(result.data);
                                        const orderText = `NID: ${cleanNid}\nDOB: ${cleanDob}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                        const createdOrderId = await handlePlacePremiumOrder(
                                          114,
                                          orderText,
                                          pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                        );
                                        const scOrderObj: Order = {
                                          id: typeof createdOrderId === 'string' ? createdOrderId : `nidv_${cleanNid}`,
                                          uid: userProfile.uid,
                                          userEmail: userProfile.email,
                                          serviceId: 114,
                                          serviceTitle: 'সার্ভার কপি (অফিশিয়াল)',
                                          status: 'completed',
                                          data: orderText,
                                          resultFile: pdfUrl || undefined,
                                          price: price,
                                          createdAt: null
                                        };
                                        const parsedServerCopy = extractServerCopyDataFromOrder(scOrderObj);
                                        if (parsedServerCopy && !pdfUrl.startsWith('data:application/pdf')) {
                                          setPreviewModal({
                                            order: scOrderObj,
                                            url: '',
                                            title: 'এনআইডি সার্ভার কপি',
                                            isOneTime: false,
                                            isImage: false,
                                            nidData: null,
                                            tinData: null,
                                            serverCopyData: parsedServerCopy,
                                            autoDownload: false
                                          });
                                        }
                                        setNidVerifyNumber('');
                                        setNidVerifyDob('');
                                      } else {
                                        alert(getSafeUserApiErrorMessage(result));
                                      }
                                    } catch (error: any) {
                                      alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                    } finally {
                                      setIsPlacingOrder(false);
                                    }
                                  } else {
                                    const success = await handlePlacePremiumOrder(114, `NID: ${cleanNid}\nDOB: ${cleanDob}`);
                                    if (success) {
                                      setNidVerifyNumber('');
                                      setNidVerifyDob('');
                                    }
                                  }
                                }}
                                disabled={!nidVerifyNumber.trim() || !nidVerifyDob.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 114)?.isActive ?? true) || globalSettings?.isNidVerifyMaintenance}
                                className="bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-teal-500/20 whitespace-nowrap"
                              >
                                {isPlacingOrder ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <FileText className="w-4 h-4" />
                                )}
                                 সার্ভার কপি বের করুন (৳{calculatePrice(products.find(p => Number(p.id) === 114)?.price ?? 35, products.find(p => Number(p.id) === 114))})
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* NID to TIN Checker Card */}
                  <div id="premium-service-115" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative lg:col-span-2 transition-all">
                    {globalSettings?.isNidToTinMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
                    )}
                    {!(products.find(p => Number(p.id) === 115)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xl font-bold text-amber-600 flex items-center gap-2">
                          <FileSearch className="w-6 h-6" />
                          NID to TIN Checker
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">এনআইডি নম্বর দিয়ে সরাসরি TIN নম্বর ও টিন সংক্রান্ত তথ্য যাচাই করুন।</p>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                        ৳{calculatePrice(products.find(p => Number(p.id) === 115)?.price ?? 50, products.find(p => Number(p.id) === 115))}
                      </span>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(115);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-amber-600 rounded-full animate-spin" />
                                <FileSearch className="w-6 h-6 text-amber-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার NID to TIN Checker অনুরোধটি প্রক্রিয়াধীন। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                          let parsedObj: any = null;
                          try {
                            if (order.resultFile?.startsWith('data:application/json')) {
                              const commaIdx = order.resultFile.indexOf(',');
                              if (commaIdx !== -1) {
                                const header = order.resultFile.slice(0, commaIdx);
                                const body = order.resultFile.slice(commaIdx + 1);
                                const jsonText = header.includes(';base64') ? atob(body) : decodeURIComponent(body);
                                parsedObj = JSON.parse(jsonText);
                              }
                            } else if (order.data) {
                              const firstBrace = order.data.indexOf('{');
                              const lastBrace = order.data.lastIndexOf('}');
                              if (firstBrace !== -1 && lastBrace > firstBrace) {
                                parsedObj = JSON.parse(order.data.slice(firstBrace, lastBrace + 1));
                              }
                            }
                          } catch {}
                          const innerData = parsedObj?.result?.data ?? parsedObj?.result ?? parsedObj?.data ?? parsedObj;
                          const foundTin = String(
                            innerData?.tin ||
                            innerData?.TIN ||
                            innerData?.tinNumber ||
                            innerData?.tin_number ||
                            innerData?.tin_no ||
                            parsedObj?.tin ||
                            ''
                          ).trim();
                          const cardTinData = extractTinDataFromOrder(order);
                          const displayPairs =
                            innerData && typeof innerData === 'object' && !Array.isArray(innerData)
                              ? Object.entries(innerData).filter(
                                  ([k, v]) =>
                                    v !== null &&
                                    v !== undefined &&
                                    v !== '' &&
                                    typeof v !== 'object' &&
                                    !['pdfUrl', 'documentUrl', 'qr', 'QR', 'photo', 'photoDataUrl'].includes(k)
                                ).slice(0, 10)
                              : [];

                          return (
                            <div className="flex flex-col items-center justify-center p-6 text-center space-y-4 min-h-[200px] animate-in fade-in zoom-in duration-300">
                              <div className="w-16 h-16 bg-amber-50 rounded-full flex items-center justify-center mb-1">
                                <CheckCircle2 className="w-8 h-8 text-amber-600" />
                              </div>
                              <div className="space-y-1">
                                <h4 className="text-lg font-bold text-slate-900 uppercase">তথ্য পাওয়া গেছে!</h4>
                                <p className="text-xs text-slate-500 font-medium">NID থেকে TIN যাচাই ফলাফল নিচে দেওয়া হলো।</p>
                              </div>

                              {foundTin && (
                                <div className="w-full max-w-md bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-3">
                                  <div className="text-left">
                                    <p className="text-[11px] font-bold text-amber-700 uppercase">পাওয়া TIN নম্বর</p>
                                    <p className="text-xl font-black text-slate-900 tracking-wider font-mono">{foundTin}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(foundTin);
                                      alert('TIN নম্বর কপি হয়েছে!');
                                    }}
                                    className="px-3 py-2 bg-white hover:bg-amber-100 text-amber-700 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    কপি
                                  </button>
                                </div>
                              )}

                              {displayPairs.length > 0 && (
                                <div className="w-full max-w-md bg-slate-50 border border-slate-200 rounded-xl p-3 text-left space-y-1.5">
                                  {displayPairs.map(([k, v]) => (
                                    <div key={k} className="flex items-start justify-between gap-2 text-xs border-b border-slate-100 last:border-0 pb-1 last:pb-0">
                                      <span className="font-bold text-slate-500 capitalize">{k}:</span>
                                      <span className="font-semibold text-slate-800 text-right break-all">{String(v)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {(order.resultFile || order.successLink) && (
                                <div className="flex flex-col w-full max-w-sm gap-2 mt-1">
                                  {cardTinData && (
                                    <button
                                      onClick={() => handleSecureDownload(order, 'view')}
                                      className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 px-4 rounded-xl transition-all cursor-pointer"
                                    >
                                      <Eye className="w-4 h-4" />
                                      TIN সার্টিফিকেট প্রিভিউ
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handleSecureDownload(order, order.resultFile ? 'resultFile' : 'successLink')}
                                    disabled={downloadingOrderId === order.id}
                                    className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-amber-500/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    {downloadingOrderId === order.id ? (
                                      <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                      <Download className="w-5 h-5" />
                                    )}
                                    ফলাফল ডাউনলোড করুন
                                  </button>
                                </div>
                              )}

                              <button
                                onClick={() => setDismissedCompletedServices(prev => [...prev, 115])}
                                className="text-xs font-bold text-slate-400 hover:text-amber-600 transition-colors pt-2 underline underline-offset-4"
                              >
                                নতুন করে চেক করুন
                              </button>
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-5">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  এনআইডি নম্বর (NID Number) <span className="text-red-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={nidToTinNid || ''}
                                  onChange={(e) => setNidToTinNid(e.target.value)}
                                  placeholder="যেমন: 4635487988 বা ১৭ সংখ্যার পিন"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all text-sm"
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  জন্ম তারিখ (ঐচ্ছিক / Optional)
                                </label>
                                <input
                                  type="text"
                                  value={nidToTinDob || ''}
                                  onChange={(e) => setNidToTinDob(e.target.value)}
                                  placeholder="YYYY-MM-DD (প্রয়োজন না হলে খালি রাখুন)"
                                  className="w-full border border-slate-200 rounded-xl px-4 py-3 text-slate-800 bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all text-sm"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                              <p className="text-xs font-bold text-slate-500">
                                চার্জ কাটা হবে: <span className="text-slate-800">৳{calculatePrice(products.find(p => Number(p.id) === 115)?.price ?? 50, products.find(p => Number(p.id) === 115))}</span>
                              </p>
                              <button
                                onClick={async () => {
                                  const cleanNid = nidToTinNid.trim();
                                  const cleanDob = nidToTinDob.trim();
                                  if (!cleanNid) {
                                    alert('দয়া করে এনআইডি নম্বর দিন।');
                                    return;
                                  }
                                  if (globalSettings?.isNidToTinApiActive) {
                                    setIsPlacingOrder(true);
                                    try {
                                      const p115 = products.find(p => Number(p.id) === 115);
                                      const price = calculatePrice(p115?.price ?? 50, p115);
                                      if (userProfile.balance < price) {
                                        alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                        setIsPlacingOrder(false);
                                        return;
                                      }

                                      const response = await fetch('/api/service/nid-to-tin', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          nid: cleanNid,
                                          dob: cleanDob,
                                          apiKey: (globalSettings.nidToTinApiKey || '').trim(),
                                          apiUrl: (globalSettings.nidToTinApiUrl || '').trim(),
                                          isTokenBased: globalSettings.isNidToTinTokenBased,
                                          tokenUrl: (globalSettings.nidToTinTokenUrl || '').trim()
                                        })
                                      });

                                      const rawResponseText = await response.text();
                                      let result: any = null;
                                      try {
                                        result = JSON.parse(rawResponseText);
                                      } catch {
                                        alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                        return;
                                      }
                                      handleProviderRateSignal(115, result);
                                      if (result.success) {
                                        const pdfUrl = result.data?.pdfUrl || result.data?.documentUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                        if (pdfUrl) {
                                          setSuccessLink(pdfUrl);
                                        }
                                        const safeSummaryData = stripLargeStrings(result.data);
                                        const orderText = `${cleanDob ? `NID: ${cleanNid}\nDOB: ${cleanDob}` : `NID: ${cleanNid}`}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                        await handlePlacePremiumOrder(
                                          115,
                                          orderText,
                                          pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                        );
                                        setNidToTinNid('');
                                        setNidToTinDob('');
                                      } else {
                                        alert(getSafeUserApiErrorMessage(result));
                                      }
                                    } catch (error: any) {
                                      alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                    } finally {
                                      setIsPlacingOrder(false);
                                    }
                                  } else {
                                    const orderText = cleanDob ? `NID: ${cleanNid}\nDOB: ${cleanDob}` : `NID: ${cleanNid}`;
                                    const success = await handlePlacePremiumOrder(115, orderText);
                                    if (success) {
                                      setNidToTinNid('');
                                      setNidToTinDob('');
                                    }
                                  }
                                }}
                                disabled={!nidToTinNid.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 115)?.isActive ?? true) || globalSettings?.isNidToTinMaintenance}
                                className="bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-amber-500/20 whitespace-nowrap"
                              >
                                {isPlacingOrder ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <FileSearch className="w-4 h-4" />
                                )}
                                TIN চেক করুন (৳{calculatePrice(products.find(p => Number(p.id) === 115)?.price ?? 50, products.find(p => Number(p.id) === 115))})
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Nagad PIN Reset Card */}
                  <div id="premium-service-116" className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative lg:col-span-2 transition-all">
                    {globalSettings?.isNagadPinResetMaintenance && (
                      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                          <Server className="w-6 h-6 text-red-500 animate-pulse" />
                        </div>
                        <h4 className="text-white font-bold text-lg">সার্ভার মেইনটেন্যান্স</h4>
                        <p className="text-slate-300 text-xs mt-1">সার্ভারের কাজ চলছে, কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
                      </div>
                    )}
                    {!(products.find(p => Number(p.id) === 116)?.isActive ?? true) && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                        <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                          <AlertTriangle className="w-6 h-6 text-amber-500" />
                        </div>
                        <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                        <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                      </div>
                    )}
                    <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xl font-bold text-slate-900 flex items-center gap-2.5">
                        <Key className="w-5 h-5 text-orange-500" />
                        নগদ পিন রিসেট ফরম (Nagad PIN Reset)
                      </h3>
                      <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                        24/7 Instant Auto Dispatch
                      </span>
                    </div>
                    <div className="p-6 space-y-6">
                      {(() => {
                        const { status, order } = getServiceStatus(116);
                        if (status === 'processing') {
                          return (
                            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 min-h-[200px]">
                              <div className="relative">
                                <div className="w-16 h-16 border-4 border-slate-100 border-t-orange-600 rounded-full animate-spin" />
                                <Key className="w-6 h-6 text-orange-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                              </div>
                              <div className="space-y-2">
                                <h4 className="text-lg font-bold text-slate-800 animate-pulse uppercase tracking-tight">অর্ডার যাচাই চলছে...</h4>
                                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                  আপনার নগদ পিন রিসেট রিকোয়েস্ট প্রক্রিয়াধীন। <br />
                                  দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                                </p>
                              </div>
                            </div>
                          );
                        }
                        if (status === 'completed' && order) {
                          let parsedObj: any = null;
                          try {
                            if (order.resultFile?.startsWith('data:application/json')) {
                              const commaIdx = order.resultFile.indexOf(',');
                              if (commaIdx !== -1) {
                                const header = order.resultFile.slice(0, commaIdx);
                                const body = order.resultFile.slice(commaIdx + 1);
                                const jsonText = header.includes(';base64') ? atob(body) : decodeURIComponent(body);
                                parsedObj = JSON.parse(jsonText);
                              }
                            } else if (order.data) {
                              const firstBrace = order.data.indexOf('{');
                              const lastBrace = order.data.lastIndexOf('}');
                              if (firstBrace !== -1 && lastBrace > firstBrace) {
                                parsedObj = JSON.parse(order.data.slice(firstBrace, lastBrace + 1));
                              }
                            }
                          } catch {}
                          const innerData = parsedObj?.result?.data ?? parsedObj?.result ?? parsedObj?.data ?? parsedObj;
                          const displayPairs =
                            innerData && typeof innerData === 'object' && !Array.isArray(innerData)
                              ? Object.entries(innerData).filter(
                                  ([k, v]) =>
                                    v !== null &&
                                    v !== undefined &&
                                    v !== '' &&
                                    typeof v !== 'object' &&
                                    !['pdfUrl', 'documentUrl'].includes(k)
                                ).slice(0, 8)
                              : [];

                          return (
                            <div className="flex flex-col items-center justify-center p-6 text-center space-y-4 min-h-[200px] animate-in fade-in zoom-in duration-300">
                              <div className="w-16 h-16 bg-orange-50 rounded-full flex items-center justify-center mb-1">
                                <CheckCircle2 className="w-8 h-8 text-orange-600" />
                              </div>
                              <div className="space-y-1">
                                <h4 className="text-lg font-bold text-slate-900 uppercase">পিন রিসেট সম্পন্ন হয়েছে!</h4>
                                <p className="text-xs text-slate-500 font-medium">আপনার নগদ পিন রিসেট রিকোয়েস্ট সফলভাবে প্রসেস হয়েছে।</p>
                              </div>
                              {displayPairs.length > 0 && (
                                <div className="w-full max-w-md bg-slate-50 border border-slate-200 rounded-xl p-3 text-left space-y-1.5">
                                  {displayPairs.map(([k, v]) => (
                                    <div key={k} className="flex items-start justify-between gap-2 text-xs border-b border-slate-100 last:border-0 pb-1 last:pb-0">
                                      <span className="font-bold text-slate-500 capitalize">{k}:</span>
                                      <span className="font-semibold text-slate-800 text-right break-all">{String(v)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {(order.resultFile || order.successLink) && (
                                <button
                                  onClick={() => handleSecureDownload(order, order.resultFile ? 'resultFile' : 'successLink')}
                                  disabled={downloadingOrderId === order.id}
                                  className="w-full max-w-sm flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50 cursor-pointer"
                                >
                                  {downloadingOrderId === order.id ? (
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                  ) : (
                                    <Download className="w-5 h-5" />
                                  )}
                                  ফলাফল ডাউনলোড করুন
                                </button>
                              )}
                              <button
                                onClick={() => setDismissedCompletedServices(prev => [...prev, 116])}
                                className="text-xs font-bold text-slate-400 hover:text-orange-600 transition-colors pt-2 underline underline-offset-4"
                              >
                                নতুন রিকোয়েস্ট পাঠান
                              </button>
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-6">
                            <div className="max-w-lg space-y-2">
                              <label className="block text-sm font-bold text-slate-800">
                                নগদ অ্যাকাউন্ট নম্বর (Mobile Number) <span className="text-red-500">*</span>
                              </label>
                              <div className="flex items-center border border-slate-200 rounded-2xl px-4 py-3 bg-white focus-within:ring-2 focus-within:ring-orange-500 focus-within:border-orange-500 transition-all">
                                <span className="text-slate-400 font-bold text-sm pr-3 select-none">+88</span>
                                <input
                                  type="tel"
                                  maxLength={14}
                                  value={nagadPinResetMobile || ''}
                                  onChange={(e) => setNagadPinResetMobile(e.target.value)}
                                  placeholder="0187XXXXXXX"
                                  className="w-full text-slate-800 bg-transparent outline-none text-sm font-medium tracking-wide"
                                />
                              </div>
                              <p className="text-xs text-slate-400 font-medium">
                                সঠিক ১১ ডিজিটের নগদ অ্যাকাউন্ট নম্বর লিখুন (যেমন: 01870000000)
                              </p>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                              <p className="text-sm font-bold text-slate-500">
                                Wallet deduction: <span className="text-slate-800">৳{calculatePrice(products.find(p => Number(p.id) === 116)?.price ?? 100, products.find(p => Number(p.id) === 116))}</span>
                              </p>
                              <button
                                onClick={async () => {
                                  const rawDigits = nagadPinResetMobile.replace(/[^0-9]/g, '');
                                  const cleanMobile = rawDigits.startsWith('8801') ? rawDigits.slice(2) : rawDigits;
                                  if (!/^01\d{9}$/.test(cleanMobile)) {
                                    alert('দয়া করে সঠিক ১১ ডিজিটের নগদ অ্যাকাউন্ট নম্বর লিখুন (যেমন: 01870000000)।');
                                    return;
                                  }
                                  if (globalSettings?.isNagadPinResetApiActive) {
                                    setIsPlacingOrder(true);
                                    try {
                                      const p116 = products.find(p => Number(p.id) === 116);
                                      const price = calculatePrice(p116?.price ?? 100, p116);
                                      if (userProfile.balance < price) {
                                        alert('অপর্যাপ্ত ব্যালেন্স! দয়া করে রিচার্জ করুন।');
                                        setIsPlacingOrder(false);
                                        return;
                                      }

                                      const response = await fetch('/api/service/nagad-pin-reset', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          mobile: cleanMobile,
                                          apiKey: (globalSettings.nagadPinResetApiKey || '').trim(),
                                          apiUrl: (globalSettings.nagadPinResetApiUrl || '').trim(),
                                          isTokenBased: globalSettings.isNagadPinResetTokenBased,
                                          tokenUrl: (globalSettings.nagadPinResetTokenUrl || '').trim()
                                        })
                                      });

                                      const rawResponseText = await response.text();
                                      let result: any = null;
                                      try {
                                        result = JSON.parse(rawResponseText);
                                      } catch {
                                        alert(`API Error (${response.status}): সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি।`);
                                        return;
                                      }
                                      handleProviderRateSignal(116, result);
                                      if (result.success) {
                                        const pdfUrl = result.data?.pdfUrl || result.data?.documentUrl || (result.data?.result ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(result.data.result, null, 2))}` : '');
                                        if (pdfUrl) {
                                          setSuccessLink(pdfUrl);
                                        }
                                        const safeSummaryData = stripLargeStrings(result.data);
                                        const orderText = `Mobile Number: ${cleanMobile}\n\nAPI Result:\n${JSON.stringify(safeSummaryData, null, 2)}`;
                                        await handlePlacePremiumOrder(
                                          116,
                                          orderText,
                                          pdfUrl ? { resultFile: pdfUrl, status: 'completed' } : { status: 'completed' }
                                        );
                                        setNagadPinResetMobile('');
                                        alert('নগদ পিন রিসেট রিকোয়েস্ট সফলভাবে পাঠানো হয়েছে!');
                                      } else {
                                        alert(getSafeUserApiErrorMessage(result));
                                      }
                                    } catch (error: any) {
                                      alert(`Failed to connect to API: ${error?.message || 'Network error'}`);
                                    } finally {
                                      setIsPlacingOrder(false);
                                    }
                                  } else {
                                    const success = await handlePlacePremiumOrder(116, `Mobile Number: ${cleanMobile}`);
                                    if (success) {
                                      setNagadPinResetMobile('');
                                    }
                                  }
                                }}
                                disabled={!nagadPinResetMobile.trim() || isPlacingOrder || !(products.find(p => Number(p.id) === 116)?.isActive ?? true) || globalSettings?.isNagadPinResetMaintenance}
                                className="bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-md shadow-orange-500/20 whitespace-nowrap"
                              >
                                {isPlacingOrder ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Send className="w-4 h-4" />
                                )}
                                পিন রিসেট রিকোয়েস্ট পাঠান
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  {/* Dynamic Admin-Added Premium Services */}
                  {products
                    .filter(p => (p.category === 'PREMIUM' || p.category === 'Premium') && !HARDCODED_PREMIUM_IDS.has(p.id))
                    .map((product) => {
                      const Icon = getIcon(product);
                      return (
                        <div key={`dyn-prem-${product.id}`} id={`premium-service-${product.id}`} className="bg-white rounded-xl border border-slate-200 overflow-hidden text-slate-800 shadow-sm relative transition-all">
                          {!product.isActive && (
                            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
                              <div className="w-12 h-12 bg-amber-500/20 rounded-full flex items-center justify-center mb-3">
                                <AlertTriangle className="w-6 h-6 text-amber-500" />
                              </div>
                              <h4 className="text-white font-bold text-lg">কাজ বন্ধ আছে</h4>
                              <p className="text-slate-300 text-xs mt-1">এই সার্ভিসটি সাময়িকভাবে বন্ধ রাখা হয়েছে।</p>
                            </div>
                          )}
                          <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-2">
                            <div>
                              <h3 className="text-xl font-bold text-indigo-600 flex items-center gap-2">
                                <Icon className="w-6 h-6" />
                                {product.titleBn}
                              </h3>
                              <p className="text-sm text-slate-500 mt-1">{product.titleEn}</p>
                            </div>
                            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
                              ৳{calculatePrice(product.price, product)}
                            </span>
                          </div>
                          <div className="p-6 space-y-4">
                            {product.shortDescription && (
                              <p className="text-sm text-slate-600">{product.shortDescription}</p>
                            )}
                            <button
                              onClick={() => product.isActive && setSelectedProduct(product)}
                              disabled={!product.isActive}
                              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                            >
                              <ShoppingCart className="w-5 h-5" />
                              অর্ডার করুন (৳{calculatePrice(product.price, product)})
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-2xl mx-auto space-y-6"
            >
              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="p-6 border-b border-slate-100">
                  <h2 className="text-xl font-bold text-slate-900">Profile Settings</h2>
                  <p className="text-sm text-slate-500 mt-1">Update your personal information</p>
                </div>
                <div className="p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row items-center gap-6">
                    <img 
                      src={profileForm.photoURL || `https://ui-avatars.com/api/?name=${profileForm.displayName || 'User'}&background=random`} 
                      alt="Profile" 
                      className="w-24 h-24 rounded-2xl object-cover border-4 border-slate-50 shadow-xl"
                    />
                    <div className="space-y-4 flex-1 w-full">
                      <label className="text-sm font-medium text-slate-500">Select Profile Picture</label>
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-3">
                        {avatars.map((avatar) => (
                          <button
                            key={avatar}
                            onClick={() => setProfileForm({ ...profileForm, photoURL: avatar })}
                            className={cn(
                              "relative w-10 h-10 rounded-xl overflow-hidden border-2 transition-all hover:scale-110",
                              profileForm.photoURL === avatar ? "border-indigo-500 ring-2 ring-indigo-500/20" : "border-slate-200 hover:border-slate-400"
                          )}
                          >
                            <img src={avatar} alt="Avatar" className="w-full h-full object-cover" />
                            {profileForm.photoURL === avatar && (
                              <div className="absolute inset-0 bg-indigo-600/20 flex items-center justify-center">
                                <CheckCircle className="w-4 h-4 text-white shadow-sm" />
                              </div>
            )}
                          </button>
                        ))}
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden border-2 border-dashed border-slate-200 hover:border-indigo-500 transition-all cursor-pointer flex items-center justify-center bg-slate-50 hover:bg-slate-100">
                          <Upload className="w-5 h-5 text-slate-400 pointer-events-none" />
                          <input 
                            type="file" 
                            className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer" 
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                if (file.size > 500 * 1024) {
                                  alert('Image size should be less than 500KB');
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  setProfileForm({ ...profileForm, photoURL: reader.result as string });
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-500">Display Name</label>
                      <input 
                        type="text" 
                        value={profileForm.displayName || ''}
                        onChange={(e) => setProfileForm({...profileForm, displayName: e.target.value})}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-slate-900"
                        placeholder="Your Name"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-500">User ID</label>
                      <div className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-sm text-indigo-600 font-bold">
                        {userProfile.userId || 'N/A'}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-500">API Key (for Resellers)</label>
                      <div className="flex gap-2">
                        <div className="flex-1 bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-600 truncate">
                          {userProfile.apiKey || 'No API Key generated yet'}
                        </div>
                        {userProfile.apiKey && (
                          <button 
                            onClick={() => {
                              navigator.clipboard.writeText(userProfile.apiKey!);
                              alert('API Key copied to clipboard!');
                            }}
                            className="px-4 py-2 bg-indigo-50 text-indigo-600 rounded-xl text-xs font-bold hover:bg-indigo-100 transition-all"
                          >
                            Copy
                          </button>
            )}
                      </div>
                      <p className="text-[10px] text-slate-400">Contact admin if you need an API Key for reselling.</p>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-500">WhatsApp Number</label>
                      <input 
                        type="tel" 
                        value={profileForm.whatsapp || ''}
                        onChange={(e) => setProfileForm({...profileForm, whatsapp: e.target.value})}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-slate-900"
                        placeholder="017XXXXXXXX"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-500">Password</label>
                      <div className="relative">
                        <input 
                          type={showPassword ? "text" : "password"}
                          value={profileForm.password || ''}
                          onChange={(e) => setProfileForm({...profileForm, password: e.target.value})}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-4 pr-12 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-slate-900"
                          placeholder="Enter new password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-none"
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4">
                    <button 
                      onClick={() => {
                        if (updateUserProfile) {
                          updateUserProfile(profileForm.displayName, profileForm.photoURL, profileForm.whatsapp, profileForm.password);
                        }
                      }}
                      className="w-full sm:w-auto bg-brand text-white px-8 py-3.5 rounded-xl font-bold hover:bg-brand-dark transition-all shadow-lg shadow-brand/20 active:scale-95 flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      Update Profile
                    </button>
                  </div>
                </div>
              </div>

              {/* Theme Color Settings */}
              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="p-6 border-b border-slate-100 flex items-center gap-3">
                  <div className="w-10 h-10 bg-brand/10 rounded-xl flex items-center justify-center">
                    <Zap className="w-5 h-5 text-brand" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">থিম কালার</h2>
                    <p className="text-sm text-slate-500">আপনার পছন্দের কালারটি সিলেক্ট করুন</p>
                  </div>
                </div>
                <div className="p-6 space-y-6">
                  <div className="space-y-4">
                    <label className="text-sm font-bold text-slate-700">একটি কালার সিলেক্ট করুন</label>
                    <div className="flex flex-wrap gap-4">
                      {themeColors.map((theme) => (
                        <button
                          key={theme.name}
                          onClick={() => handleUpdateThemeColor(theme.color)}
                          className={cn(
                            "w-10 h-10 rounded-full transition-all hover:scale-110",
                            selectedThemeColor === theme.color ? "ring-4 ring-offset-2 ring-brand" : ""
                          )}
                          style={{ backgroundColor: theme.color }}

            title={theme.name}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4 pt-4 border-t border-slate-100">
                    <label className="text-sm font-bold text-slate-700">কাস্টম কালার</label>
                    <div className="flex flex-wrap items-center gap-4">
                      <input 
                        type="color" 
                        value={customColor}
                        onChange={(e) => setCustomColor(e.target.value)}
                        className="w-full h-12 rounded-xl cursor-pointer border border-slate-200"
                      />
                      <button 
                        onClick={() => handleUpdateThemeColor(customColor)}
                        className="flex-1 min-w-[120px] bg-brand text-white px-6 py-3 rounded-xl font-bold hover:bg-brand-dark transition-all flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        প্রয়োগ করুন
                      </button>
                      <button 
                        onClick={() => handleUpdateThemeColor('#10b981')}
                        className="flex-1 min-w-[120px] bg-slate-100 text-slate-600 px-6 py-3 rounded-xl font-bold hover:bg-slate-200 transition-all flex items-center justify-center gap-2"
                      >
                        <History className="w-4 h-4" />
                        রিসেট
                      </button>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                      <p className="text-xs text-slate-500 font-medium tracking-tight">এই কালারটি বাটন, স্ক্রলবার, এবং অনেক জায়গায় হাইলাইট হিসেবে ব্যবহার হবে।</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Login & Security */}
              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="p-6 border-b border-slate-100 flex items-center gap-3">
                  <div className="w-10 h-10 bg-brand/10 rounded-xl flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5 text-brand" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">লগইন ও সিকিউরিটি</h2>
                    <p className="text-sm text-slate-500">আপনার অ্যাকাউন্ট কোথা থেকে লগইন হয়েছে এবং কোন সেশনগুলো চালু আছে তা মনিটর করুন</p>
                  </div>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Current Session */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider">এই সেশন</h3>
                      <div className="space-y-3">
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Session ID</label>
                          <p className="text-sm font-medium text-slate-900 truncate font-mono">{localStorage.getItem('sessionId') || 'Unknown'}</p>
                        </div>
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">IP Address</label>
                          <p className="text-sm font-medium text-slate-900">103.234.203.55</p> 
                        </div>
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Device / Browser</label>
                          <p className="text-[10px] font-medium text-slate-700 leading-relaxed">{navigator.userAgent}</p>
                        </div>
                      </div>
                    </div>

                    {/* Security Actions */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider">সিকিউরিটি একশন</h3>
                      <div className="space-y-3">
                        <button 
                          onClick={handleLogoutOtherSessions}
                          className="w-full h-12 bg-brand text-white rounded-xl font-bold hover:bg-brand-dark transition-all flex items-center justify-center gap-2"
                        >
                          <LogOut className="w-4 h-4 rotate-180" />
                          অন্যান্য সেশন লগআউট
                        </button>
                        <button 
                          onClick={handleLogoutAllSessions}
                          className="w-full h-12 bg-red-100 text-red-600 rounded-xl font-bold hover:bg-red-200 transition-all flex items-center justify-center gap-2"
                        >
                          <LogOut className="w-4 h-4" />
                          সব সেশন থেকে লগআউট
                        </button>
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                          <p className="text-xs text-slate-500 font-medium leading-relaxed">
                            <span className="font-bold text-slate-700">টিপস:</span> "অন্যান্য সেশন লগআউট" করলে আপনার এই ডিভাইসের লগইন থাকবে, বাকি সব ডিভাইস থেকে বের হয়ে যাবে।
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sessions & Login History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                  <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 uppercase">একটিভ সেশন ({sessions.length})</h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-brand/10 text-brand rounded-full">{sessions.length} টি</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                          <th className="px-6 py-4">Session / Device</th>
                          <th className="px-6 py-4">IP</th>
                          <th className="px-6 py-4">Last Seen</th>
                          <th className="px-6 py-4">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {sessions.map((sess) => (
                          <tr key={sess.id}>
                            <td className="px-6 py-4">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-800 truncate block max-w-[80px] font-mono">{sess.id}</span>
                                  {sess.id === localStorage.getItem('sessionId') && (
                                    <span className="text-[8px] font-black bg-emerald-100 text-emerald-600 px-1.5 py-0.5 rounded uppercase tracking-tighter">Current</span>
            )}
                                </div>
                                <p className="text-[8px] text-slate-500 leading-tight max-w-[120px] line-clamp-3">{sess.userAgent}</p>
                              </div>
                            </td>
                            <td className="px-6 py-4 font-bold text-slate-600 text-xs">{sess.ip || '103.234.203.55'}</td>
                            <td className="px-6 py-4 text-xs font-medium text-slate-500">{sess.lastSeen?.toDate().toLocaleString() || 'N/A'}</td>
                            <td className="px-6 py-4">
                              {sess.id !== localStorage.getItem('sessionId') && (
                                <button 
                                  onClick={async () => {
                                    await updateDoc(doc(db, 'sessions', sess.id), { active: false });
                                    alert('Session terminated.');
                                  }}
                                  className="text-red-500 hover:text-red-700 transition-colors"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
            )}
                              {sess.id === localStorage.getItem('sessionId') && (
                                <span className="text-slate-300">—</span>
            )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                  <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 uppercase">লগইন হিস্ট্রি</h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-50 text-indigo-600 rounded-full">{loginHistory.length} টি</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                          <th className="px-6 py-4">সময়</th>
                          <th className="px-6 py-4">IP</th>
                          <th className="px-6 py-4">Device</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {loginHistory.map((hist) => (
                          <tr key={hist.id}>
                            <td className="px-6 py-4 whitespace-nowrap font-bold text-slate-700 text-xs">
                              {hist.timestamp?.toDate().toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                            </td>
                            <td className="px-6 py-4 font-bold text-slate-600 text-xs">{hist.ip || '103.234.203.55'}</td>
                            <td className="px-6 py-4 text-[9px] text-slate-500 max-w-[150px] line-clamp-2">{hist.userAgent}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </main>

      {/* Completed Orders Picker Modal */}
      <AnimatePresence>
        {showCompletedOrdersPicker && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCompletedOrdersPicker(false)}
              className="absolute inset-0 bg-slate-900/60"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-emerald-100 text-emerald-600 rounded-xl">
                    <CheckCircle className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold tracking-tight text-slate-800">Select Order Type</h3>
                    <p className="text-xs text-slate-500 font-medium">Choose which completed orders to view.</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowCompletedOrdersPicker(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 grid grid-cols-1 gap-4">
                <button
                  onClick={() => {
                    setActiveTab('premium-orders');
                    setShowCompletedOrdersPicker(false);
                  }}
                  className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50 cursor-pointer transition-all group"
                >
                  <div className="px-3 py-3 rounded-xl bg-amber-100 text-amber-600">
                    <Crown className="w-6 h-6" />
                  </div>
                  <div className="text-left">
                    <h4 className="font-bold text-slate-900 group-hover:text-amber-700 transition-colors">Premium Orders</h4>
                    <p className="text-xs text-slate-500">View automated and premium service orders.</p>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setActiveTab('completed-orders');
                    setShowCompletedOrdersPicker(false);
                  }}
                  className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50 cursor-pointer transition-all group"
                >
                  <div className="px-3 py-3 rounded-xl bg-emerald-100 text-emerald-600">
                    <CheckCircle className="w-6 h-6" />
                  </div>
                  <div className="text-left">
                    <h4 className="font-bold text-slate-900 group-hover:text-emerald-700 transition-colors">Completed Orders</h4>
                    <p className="text-xs text-slate-500">View normal standard service orders.</p>
                  </div>
                </button>
              </div>
            </motion.div>
          </div>
            )}
      </AnimatePresence>

      {/* Order Modal */}
      <AnimatePresence>
        {selectedProduct && (() => {
          const isDriveLinkMode = selectedProduct.isDriveLinkMode || 
            (selectedProduct.id === 13 && globalSettings?.isSmartCardApiActive) ||
            (selectedProduct.id === 19 && globalSettings?.isNicknameApiActive) ||
            (selectedProduct.id === 21 && globalSettings?.isVaccineCardApiActive) ||
            (selectedProduct.id === 20 && globalSettings?.isPscVectorApiActive);

          return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedProduct(null)}
                className="absolute inset-0 bg-slate-950/70"
              />
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative w-full max-w-4xl bg-[#1e293b] rounded-3xl border border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
              >
                <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-800/50">
                  <div className="flex items-center gap-3">
                    <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg", selectedProduct.color || 'bg-indigo-600')}>
                      {(() => {
                        const Icon = getIcon(selectedProduct);
                        return <Icon className="w-6 h-6 text-white" />;
                      })()}
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-white">{selectedProduct.titleBn}</h2>
                      <p className="text-xs text-slate-400 font-medium uppercase tracking-wider">{selectedProduct.titleEn}</p>
                    </div>
                  </div>

                  {/* Demo Button */}
                  {selectedProduct.demoUrl && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowDemoModal(true);
                      }}
                      className="flex items-center gap-2 px-4 py-2 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-500 font-bold hover:bg-amber-500/20 transition-all text-xs"
                    >
                      <Eye className="w-4 h-4" />
                      View Demo / ডেমো দেখুন
                    </button>

            )}
                  <button 
                    onClick={() => setSelectedProduct(null)}
                    className="p-2 hover:bg-slate-800 rounded-xl transition-all border border-transparent hover:border-slate-700"
                  >
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

              <div className="p-0 flex-1 overflow-y-auto custom-scrollbar">
                <div className="grid grid-cols-1 lg:grid-cols-2">
                  {/* Left Side: Details */}
                  <div className="p-8 space-y-8 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-800/20">
                    {selectedProduct.shortDescription && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-black text-indigo-400 uppercase tracking-widest flex items-center gap-2">
                          <Info className="w-4 h-4" />
                          About Service
                        </h3>
                        <p className="text-slate-300 leading-relaxed">{selectedProduct.shortDescription}</p>
                      </div>

            )}
                    {selectedProduct.fullDescription && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-black text-indigo-400 uppercase tracking-widest flex items-center gap-2">
                          <FileText className="w-4 h-4" />
                          Full Details
                        </h3>
                        <p className="text-slate-400 text-sm leading-relaxed whitespace-pre-wrap">{selectedProduct.fullDescription}</p>
                      </div>

            )}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-4 bg-slate-800/50 rounded-2xl border border-slate-700">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Delivery Time</p>
                        <div className="flex items-center gap-2 text-emerald-400">
                          <Clock className="w-4 h-4" />
                          <span className="font-bold">{selectedProduct.deliveryTime || '1-2 Hours'}</span>
                        </div>
                      </div>
                      <div className="p-4 bg-slate-800/50 rounded-2xl border border-slate-700">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Category</p>
                        <div className="flex items-center gap-2 text-indigo-400">
                          <Tag className="w-4 h-4" />
                          <span className="font-bold">{selectedProduct.category}</span>
                        </div>
                      </div>
                    </div>

                    {selectedProduct.requiredDocuments && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-black text-amber-400 uppercase tracking-widest flex items-center gap-2">
                          <ShieldCheck className="w-4 h-4" />
                          Required Documents
                        </h3>
                        <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4">
                          <ul className="space-y-2">
                            {selectedProduct.requiredDocuments.split('\n').map((doc, idx) => (
                              <li key={idx} className="flex items-start gap-2 text-sm text-slate-300">
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                                {doc}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

            )}
                    {selectedProduct.instructions && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-black text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                          <Zap className="w-4 h-4" />
                          Instructions
                        </h3>
                        <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-4">
                          <p className="text-sm text-slate-300 leading-relaxed">{selectedProduct.instructions}</p>
                        </div>
                      </div>
            )}
                  </div>

                  {/* Right Side: Form */}
                  <div className="p-8 space-y-6">
                    {selectedProduct.options && selectedProduct.options.filter(opt => opt.isActive !== false).length > 0 && (
                      <div className="space-y-4">
                        <label className="text-sm font-bold text-slate-400 flex items-center gap-2">
                          <LayoutGrid className="w-4 h-4" />
                          Select Option <span className="text-red-500">*</span>
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selectedProduct.options.filter(opt => opt.isActive !== false).map((option) => {
                            const isSelected = selectedOptions.some(o => o.name === option.name);
                            return (
                            <button
                              key={option.name}
                              onClick={() => {
                                setSelectedOptions([option]);
                              }}
                              className={cn(
                                "px-4 py-3 rounded-xl border text-sm font-bold transition-all text-left flex flex-col gap-1",
                                isSelected 
                                  ? "bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-500/20" 
                                  : "bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-500"
                          )}
                            >
                              <span>{option.name}</span>
                              <span className={cn("text-xs", isSelected ? "text-indigo-200" : "text-emerald-400")}>
                                ৳{calculatePrice(option.price, selectedProduct || undefined)}
                              </span>
                            </button>
                            );
                          })}
                        </div>
                      </div>

            )}
                    <div className="space-y-4">
                      <label className="text-sm font-bold text-slate-400 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Edit3 className="w-4 h-4" />
                          {isDriveLinkMode ? "Google Drive Link (গুগল ড্রাইভ লিংক)" : "Order Details / Data"} <span className="text-red-500">*</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500">পরিমাণ (Quantity):</span>
                          <input 
                            type="number" 
                            min="1" 
                            max="100" 
                            value={quantity} 
                            onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                            className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 w-20 text-sm text-white text-center focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          />
                        </div>
                      </label>
                      {isDriveLinkMode ? (
                        <div className="space-y-2">
                          <input 
                            type="url"
                            value={orderData || ''}
                            onChange={(e) => setOrderData(e.target.value)}
                            placeholder="https://drive.google.com/..."
                            className="w-full bg-slate-800 border border-slate-700 rounded-2xl px-4 py-4 text-sm text-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                          />
                          <p className="text-[10px] text-indigo-400 italic">
                            * এপিআই মোড চালু আছে। দয়া করে আপনার ফাইলের গুগল ড্রাইভ লিংকটি এখানে দিন।
                          </p>
                        </div>
                      ) : (
                        <textarea 
                          value={orderData || ''}
                          onChange={(e) => setOrderData(e.target.value)}
                          placeholder={selectedProduct.defaultData ? "Fill in the template below..." : "Enter the required information for this service..."}
                          className="w-full bg-slate-800 border border-slate-700 rounded-2xl px-4 py-4 text-sm text-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all min-h-[200px] resize-none font-medium"
                        />
            )}
                    </div>

                    {(selectedProduct.showFileUpload !== false) && (
                      <div className="space-y-4">
                        <label className="text-sm font-bold text-slate-400 flex items-center gap-2">
                          <Plus className="w-4 h-4" />
                          {selectedProduct.requiresFileUpload ? "Upload Document (Required)" : "Upload Document (Optional)"}
                          {selectedProduct.requiresFileUpload && <span className="text-red-500">*</span>}
                        </label>
                        
                        {isFileUploading && (
                          <div className="w-full bg-slate-800/80 border border-indigo-500/30 rounded-2xl p-4 flex items-center gap-3 animate-pulse">
                            <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                            <span className="text-xs font-semibold text-indigo-400">{uploadProgressMsg}</span>
                          </div>

            )}
                        <div className="flex flex-wrap items-center justify-start w-full gap-4">
                          {orderFiles.length === 0 ? (
                          <div className="relative flex flex-col items-center justify-center w-full h-28 border-2 border-slate-700 border-dashed rounded-2xl cursor-pointer bg-slate-800/50 hover:bg-slate-800 transition-all overflow-hidden">
                            <input 
                              type="file" 
                              multiple
                              className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer disabled:opacity-0 disabled:cursor-not-allowed" 
                              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.rar,application/zip,application/x-zip-compressed,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                              onChange={async (e) => {
                                const files = e.target.files;
                                if (files && files.length > 0) {
                                  setIsFileUploading(true);
                                  setUploadProgressMsg('Uploading files...');
                                  const newUploadedFiles: string[] = [];
                                  try {
                                    for (let i = 0; i < files.length; i++) {
                                      const file = files[i];
                                      if (file.size > 302 * 1024 * 1024) {
                                        alert(`File "${file.name}" is too large. Max 300MB allowed.`);
                                        continue;
                                      }
                                      setUploadProgressMsg(`Uploading ${file.name} (${i + 1}/${files.length})...`);
                                      const uploadedUrl = await uploadFile(file, (_percent, statusText) => {
                                        setUploadProgressMsg(`${file.name}: ${statusText}`);
                                      });
                                      newUploadedFiles.push(uploadedUrl);
                                    }
                                    if (newUploadedFiles.length > 0) {
                                      setOrderFiles(prev => [...prev, ...newUploadedFiles]);
                                    }
                                  } catch (err: any) {
                                    console.error("Upload error", err);
                                    alert(err.message || "Failed to upload the files.");
                                  } finally {
                                    setIsFileUploading(false);
                                    setUploadProgressMsg('');
                                    e.target.value = '';
                                  }
                                }
                              }}
                            />
                            <div className="flex flex-col items-center justify-center pt-5 pb-6 pointer-events-none z-0 relative">
                              <Plus className="w-6 h-6 text-slate-500 mb-2" />
                              <p className="text-xs text-slate-500 text-center px-4">Click to upload document(s)<br/><span className="text-[10px] text-slate-600">(You can select multiple files • Max 300MB)</span></p>
                            </div>
                          </div>
                          ) : (
                          <div className="flex flex-wrap items-center gap-4 w-full">
                            {orderFiles.map((file, index) => (
                              <div key={index} className="relative w-24 h-24 rounded-2xl overflow-hidden border-2 border-emerald-500/30 bg-slate-800 flex flex-col items-center justify-center group">
                                {file.startsWith('data:image/') ? (
                                  <img src={file} className="w-full h-full object-cover" alt="upload preview" />
                                ) : (
                                  <>
                                    <CheckCircle className="w-8 h-8 text-emerald-400 mb-1" />
                                    <span className="text-[10px] font-bold text-slate-300 break-words px-1 cursor-pointer text-center truncate w-full" onClick={() => window.open(file, '_blank')}>Doc {index + 1}</span>
                                  </>
            )}
                                <button
                                  type="button"
                                  onClick={(e) => { e.preventDefault(); setOrderFiles(orderFiles.filter((_, i) => i !== index)); }}
                                  className="absolute top-1 right-1 bg-red-500/80 hover:bg-red-500 text-white rounded-full p-1 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-all z-10"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                            <div className="relative flex flex-col items-center justify-center w-24 h-24 border-none rounded-2xl cursor-pointer bg-[#3b82f6] hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-500/20 active:scale-95 overflow-hidden">
                              <Plus className="w-8 h-8 text-white stroke-[3] pointer-events-none" />
                              <input 
                                type="file" 
                                multiple
                                className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer disabled:opacity-0 disabled:cursor-not-allowed" 
                                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.rar,application/zip,application/x-zip-compressed,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                                onChange={async (e) => {
                                  const files = e.target.files;
                                  if (files && files.length > 0) {
                                    setIsFileUploading(true);
                                    setUploadProgressMsg('Uploading files...');
                                    const newUploadedFiles: string[] = [];
                                    try {
                                      for (let i = 0; i < files.length; i++) {
                                        const file = files[i];
                                        if (file.size > 302 * 1024 * 1024) {
                                          alert(`File "${file.name}" is too large. Max 300MB allowed.`);
                                          continue;
                                        }
                                        setUploadProgressMsg(`Uploading ${file.name} (${i + 1}/${files.length})...`);
                                        const uploadedUrl = await uploadFile(file, (_percent, statusText) => {
                                          setUploadProgressMsg(`${file.name}: ${statusText}`);
                                        });
                                        newUploadedFiles.push(uploadedUrl);
                                      }
                                      if (newUploadedFiles.length > 0) {
                                        setOrderFiles(prev => [...prev, ...newUploadedFiles]);
                                      }
                                    } catch (err: any) {
                                      console.error("Upload error", err);
                                      alert("Upload failed: " + err.message);
                                    } finally {
                                      setIsFileUploading(false);
                                      setUploadProgressMsg('');
                                      e.target.value = '';
                                    }
                                  }
                                }}
                              />
                            </div>
                          </div>
            )}
                      </div>
                    </div>
            )}
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-slate-800 bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-6">
                <div className="flex items-center gap-6 w-full sm:w-auto">
                  <div className="flex flex-col">
                    <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest mb-1">Total Price</p>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-black text-emerald-400">৳{currentPrice}</p>
                      {selectedProduct.discountPrice && (
                        <span className="text-sm text-slate-500 line-through">৳{selectedProduct.price * quantity}</span>
            )}
                    </div>
                  </div>
                  <div className="h-10 w-px bg-slate-700 hidden sm:block" />
                  <div className="flex flex-col">
                    <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest mb-1">Your Balance</p>
                    <p className={cn("text-xl font-bold", userProfile.balance >= currentPrice ? "text-emerald-400" : "text-red-400")}>
                      ৳{userProfile.balance.toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <button 
                    onClick={() => setSelectedProduct(null)}
                    className="flex-1 sm:flex-none px-6 py-3 bg-slate-800 text-slate-400 rounded-xl font-bold hover:bg-slate-700 transition-all"
                  >
                    Cancel
                  </button>
                  <div className="flex flex-col items-end gap-1">
                    <button 
                      onClick={handlePlaceOrder}
                      disabled={isPlacingOrder || isFileUploading || userProfile.balance < currentPrice || (!orderData && orderFiles.length === 0) || ((selectedProduct.showFileUpload !== false) && selectedProduct.requiresFileUpload && orderFiles.length === 0)}
                      className="flex-[2] sm:flex-none px-10 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 active:scale-95 flex items-center justify-center gap-2"
                    >
                      {isPlacingOrder ? (
                        <div className="flex items-center gap-2">
                          <div className="w-5 h-5 border-2 border-white/60 border-t-white rounded-full animate-spin" />
                          <span className="animate-pulse">Processing / প্রসেসিং হচ্ছে...</span>
                        </div>
                      ) : isFileUploading ? (
                        <span>Uploading...</span>
                      ) : (
                        <>
                          <ShoppingCart className="w-5 h-5" />
                          {selectedProduct.orderButtonText || 'অর্ডার করুন'}
                        </>
            )}
                    </button>
                    {(!orderData && orderFiles.length === 0) && (
                      <p className="text-[10px] text-amber-500 font-bold italic animate-pulse">
                        * দয়া করে তথ্য দিন অথবা ফাইল আপলোড করুন
                      </p>
            )}
                    {((selectedProduct.showFileUpload !== false) && selectedProduct.requiresFileUpload && orderFiles.length === 0) && (
                      <p className="text-[10px] text-red-500 font-bold italic animate-pulse">
                        * এই সার্ভিসের জন্য ফাইল আপলোড করা বাধ্যতামূলক
                      </p>
            )}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        );
      })()}
      </AnimatePresence>

      {/* Mobile Bottom Navigation */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-lg border-t border-slate-200 px-4 py-2 flex items-center justify-around z-50 pb-safe shadow-[0_-8px_30px_rgba(0,0,0,0.08)]">
        <button 
          onClick={() => setActiveTab('dashboard')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'dashboard' ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <Home className={cn("w-6 h-6 transition-transform", activeTab === 'dashboard' && "scale-110")} />
          <span className="text-[10px] font-bold">Dashboard</span>
          {activeTab === 'dashboard' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-indigo-600 rounded-full" />
            )}
        </button>
        <button 
          onClick={() => setActiveTab('services')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'services' ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <LayoutDashboard className={cn("w-6 h-6 transition-transform", activeTab === 'services' && "scale-110")} />
          <span className="text-[10px] font-bold">Services</span>
          {activeTab === 'services' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-indigo-600 rounded-full" />
            )}
        </button>
        <button 
          onClick={() => setActiveTab('history')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'history' ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <History className={cn("w-6 h-6 transition-transform", activeTab === 'history' && "scale-110")} />
          <span className="text-[10px] font-bold">History</span>
          {activeTab === 'history' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-indigo-600 rounded-full" />
            )}
        </button>
        <button 
          onClick={() => setActiveTab('rejected')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'rejected' ? "text-red-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <XCircle className={cn("w-6 h-6 transition-transform", activeTab === 'rejected' && "scale-110")} />
          <span className="text-[10px] font-bold">Rejected</span>
          {activeTab === 'rejected' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-red-600 rounded-full" />
            )}
        </button>
        <button 
          onClick={() => setShowRechargeModal(true)} 
          className="flex flex-col items-center gap-1 -mt-10 group"
        >
          <div className="w-16 h-16 bg-emerald-600 rounded-full flex items-center justify-center shadow-xl shadow-emerald-500/40 border-4 border-white group-active:scale-95 transition-transform">
            <Wallet className="w-7 h-7 text-white" />
          </div>
          <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wider">Recharge</span>
        </button>
        <button 
          onClick={() => setActiveTab('premium')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'premium' ? "text-yellow-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <Crown className={cn("w-6 h-6 transition-transform", activeTab === 'premium' && "scale-110")} />
          <span className="text-[10px] font-bold">Premium</span>
          {activeTab === 'premium' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-yellow-600 rounded-full" />
            )}
        </button>
        <button 
          onClick={() => setActiveTab('settings')} 
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all relative",
            activeTab === 'settings' ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"
                          )}
        >
          <Settings className={cn("w-6 h-6 transition-transform", activeTab === 'settings' && "scale-110")} />
          <span className="text-[10px] font-bold">Settings</span>
          {activeTab === 'settings' && (
            <motion.div layoutId="mobile-nav-active" className="absolute -bottom-2 w-1 h-1 bg-indigo-600 rounded-full" />
            )}
        </button>
      </div>

      {/* Success Notification */}
      <AnimatePresence>
        {showSuccess && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white border border-slate-200 rounded-3xl shadow-2xl p-8 max-w-sm w-full text-center"
            >
              <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle className="w-10 h-10 text-emerald-600" />
              </div>
              <h2 className="text-2xl font-black text-slate-900 mb-2">Order Success!</h2>
              <p className="text-slate-500 mb-6">আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে।</p>
              
              {lastCompletedOrder && (lastCompletedOrder.resultFile || lastCompletedOrder.successLink) && (
                <div className="space-y-2.5 mb-5">
                  <button
                    onClick={() => {
                      const target = lastCompletedOrder;
                      setShowSuccess(false);
                      handleSecureDownload(target, 'view');
                    }}
                    className="w-full py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Eye className="w-5 h-5" />
                    সার্টিফিকেট / ফাইল দেখুন
                  </button>
                  <button
                    onClick={() => handleSecureDownload(lastCompletedOrder, lastCompletedOrder.resultFile ? 'resultFile' : 'successLink')}
                    disabled={downloadingOrderId === lastCompletedOrder.id}
                    className="w-full py-3 bg-orange-600 text-white rounded-2xl font-bold hover:bg-orange-700 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {downloadingOrderId === lastCompletedOrder.id ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Download className="w-5 h-5" />
                    )}
                    ফাইল ডাউনলোড করুন
                  </button>
                </div>
              )}
              
              <button 
                onClick={() => {
                  setShowSuccess(false);
                  setSuccessLink(null);
                  setLastCompletedOrder(null);
                  setSelectedProduct(null);
                  setOrderData('');
                  setOrderFiles([]);
                }}
                className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-black hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-500/20"
              >
                Close
              </button>
            </motion.div>
          </div>
            )}
      </AnimatePresence>

      {/* Recharge Modal */}
      <AnimatePresence>
        {showRechargeModal && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowRechargeModal(false)}
              className="absolute inset-0 bg-slate-900/60"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl p-8 space-y-6"
            >
              <div className="text-center space-y-2">
                <div className="w-16 h-16 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Wallet className="w-8 h-8 text-emerald-600" />
                </div>
                <h2 className="text-2xl font-black text-slate-900">Recharge Balance</h2>
                <p className="text-sm text-slate-500">Send money to any of these numbers</p>
              </div>

              <div className="space-y-3">
                {globalSettings?.bkashNumber && (
                  <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Bkash</span>
                    <span className="font-black text-slate-900 text-lg">{globalSettings.bkashNumber}</span>
                  </div>
            )}
                {globalSettings?.nagadNumber && (
                  <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Nagad</span>
                    <span className="font-black text-slate-900 text-lg">{globalSettings.nagadNumber}</span>
                  </div>
            )}
                {globalSettings?.rocketNumber && (
                  <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Rocket</span>
                    <span className="font-black text-slate-900 text-lg">{globalSettings.rocketNumber}</span>
                  </div>
            )}
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center gap-3">
                  <Info className="w-5 h-5 text-amber-600 flex-shrink-0" />
                  <p className="text-xs text-amber-700 font-medium">
                    Minimum recharge amount is ৳{Number(globalSettings?.minRechargeAmount) > 0 ? Number(globalSettings?.minRechargeAmount) : 200}. (সর্বনিম্ন রিচার্জ ৳{Number(globalSettings?.minRechargeAmount) > 0 ? Number(globalSettings?.minRechargeAmount) : 200})
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase ml-1">Amount</label>
                  <input 
                    type="number" 
                    min={Number(globalSettings?.minRechargeAmount) > 0 ? Number(globalSettings?.minRechargeAmount) : 200}
                    placeholder={`Min ${Number(globalSettings?.minRechargeAmount) > 0 ? Number(globalSettings?.minRechargeAmount) : 200}৳`} 
                    value={rechargeData.amount || ''} 
                    onChange={(e) => setRechargeData({...rechargeData, amount: e.target.value})} 
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900" 
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase ml-1">Sender Number</label>
                  <input 
                    type="text" 
                    placeholder="017XXXXXXXX" 
                    value={rechargeData.senderNumber || ''} 
                    onChange={(e) => setRechargeData({...rechargeData, senderNumber: e.target.value})} 
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900" 
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase ml-1">Transaction ID</label>
                  <input 
                    type="text" 
                    placeholder="TRX12345678" 
                    value={rechargeData.trxID || ''} 
                    onChange={(e) => setRechargeData({...rechargeData, trxID: e.target.value})} 
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900" 
                  />
                </div>
              </div>
              <div className="flex gap-4">
                <button onClick={() => setShowRechargeModal(false)} className="flex-1 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all">Cancel</button>
                <button 
                  onClick={async () => {
                    const minRecharge = Number(globalSettings?.minRechargeAmount) > 0 ? Number(globalSettings?.minRechargeAmount) : 200;
                    const amount = Number(rechargeData.amount);
                    if (!Number.isFinite(amount) || amount < minRecharge || !rechargeData.senderNumber.trim() || !rechargeData.trxID.trim()) {
                      alert(`অনুগ্রহ করে কমপক্ষে ৳${minRecharge} এবং সঠিক Sender Number ও Transaction ID দিন।`);
                      return;
                    }
                    await addDoc(collection(db, 'orders'), {
                      uid: userProfile.uid,
                      userEmail: (userProfile.email || '').trim().toLowerCase(),
                      serviceTitle: 'Recharge Request',
                      status: 'pending',
                      amount: amount,
                      senderNumber: rechargeData.senderNumber,
                      trxID: rechargeData.trxID,
                      createdAt: serverTimestamp()
                    });

                    // Send SMS to admin
                    sendAdminNotifications(`New Recharge Request! User: ${userProfile.email}, Amount: ৳${amount}, TrxID: ${rechargeData.trxID}`);

                    setShowRechargeModal(false);
                    setRechargeData({ amount: '', senderNumber: '', trxID: '' });
                    alert('Recharge request sent to admin.');
                  }}
                  className="flex-1 py-4 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 shadow-lg shadow-emerald-500/20 transition-all"
                >
                  Send Request
                </button>
              </div>
            </motion.div>
          </div>
            )}
      </AnimatePresence>

        {smartVoterModalOpen && (
          <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-8 max-w-lg w-full space-y-6 relative overflow-hidden"
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-2xl font-bold text-slate-800">স্মার্ট ভোটার অনুসন্ধান</h2>
                <button onClick={() => setSmartVoterModalOpen(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 group transition-all">
                  <X className="w-6 h-6 group-hover:rotate-90 transition-transform" />
                </button>
              </div>

              {(() => {
                const { status, order } = getServiceStatus(105);
                if (status === 'processing') {
                  return (
                    <div className="flex flex-col items-center justify-center p-8 text-center space-y-4">
                      <div className="relative">
                        <div className="w-16 h-16 border-4 border-slate-100 border-t-teal-600 rounded-full animate-spin" />
                        <Search className="w-6 h-6 text-teal-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                      </div>
                      <div className="space-y-2">
                        <h4 className="text-lg font-bold text-slate-800 animate-pulse tracking-tight">অনুসন্ধান করা হচ্ছে...</h4>
                        <p className="text-xs text-slate-500 leading-relaxed font-medium">
                          আপনার ভোটার তথ্যটি অনুসন্ধান করা হচ্ছে। <br />
                          দয়া করে কিছুক্ষণ অপেক্ষা করুন।
                        </p>
                      </div>
                    </div>
                  );
                }
                if (status === 'completed' && order) {
                   return (
                     <div className="flex flex-col items-center justify-center p-4 text-center space-y-4 animate-in fade-in zoom-in duration-300">
                        <div className="w-16 h-16 bg-teal-50 rounded-full flex items-center justify-center mb-2">
                          <CheckCircle2 className="w-8 h-8 text-teal-600" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-lg font-bold text-slate-900 uppercase">তথ্য পাওয়া গেছে!</h4>
                          <p className="text-xs text-slate-500 font-medium">আপনার ভোটার তথ্যটি এখন দেখার জন্য প্রস্তুত।</p>
                        </div>
                        {order.resultFile && (
                          <div className="flex flex-col w-full gap-2 mt-2">
                            <button 
                              onClick={() => handleSecureDownload(order, 'resultFile')}
                              disabled={downloadingOrderId === order.id}
                              className="w-full flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-teal-500/20 disabled:opacity-50 cursor-pointer"
                            >
                              {downloadingOrderId === order.id ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                <Download className="w-5 h-5" />
            )}
                              ফাইল ডাউনলোড করুন
                            </button>
                          </div>
            )}
                        {order.successLink && (
                          <div className="flex w-full gap-2 mt-2">
                            <button 
                              onClick={() => handleSecureDownload(order, 'successLink')}
                              disabled={downloadingOrderId === order.id}
                              className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20 disabled:opacity-50 cursor-pointer"
                            >
                              {downloadingOrderId === order.id ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                <Download className="w-5 h-5" />
            )}
                              ডাউনলোড করুন
                            </button>
                            {!order.isCopyExpired ? (
                                       <button 
                                         onClick={() => handleCopyOrderLink(order)}
                                         className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all cursor-pointer"

            title="Copy Link (One-Time Copy Limit)"
                                       >
                                         <Copy className="w-5 h-5" />
                                       </button>
                                     ) : (
                                       <button 
                                         disabled
                                         className="p-3 bg-slate-200 text-slate-400 rounded-xl cursor-not-allowed flex items-center justify-center"

                                         title="Already Copied & Locked (One-Time Limit)"
                                       >
                                         <Lock className="w-5 h-5 text-slate-400" />
                                       </button>

            )}
                          </div>
            )}
                        <button 
                          onClick={() => setDismissedCompletedServices(prev => [...prev, 105])}
                          className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors pt-2 underline underline-offset-4"
                        >
                          নতুন করে অনুসন্ধান করুন
                        </button>
                      </div>
                  );
                }
                return (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <input type="text" placeholder="বিভাগ" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.division || ''} onChange={(e) => setSmartVoterData({...smartVoterData, division: e.target.value})} />
                      <input type="text" placeholder="জেলা" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.district || ''} onChange={(e) => setSmartVoterData({...smartVoterData, district: e.target.value})} />
                      <input type="text" placeholder="আসন" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.seat || ''} onChange={(e) => setSmartVoterData({...smartVoterData, seat: e.target.value})} />
                      <input type="text" placeholder="উপজেলা" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.upazila || ''} onChange={(e) => setSmartVoterData({...smartVoterData, upazila: e.target.value})} />
                      <input type="text" placeholder="ইউনিয়ন" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.union || ''} onChange={(e) => setSmartVoterData({...smartVoterData, union: e.target.value})} />
                      <input type="text" placeholder="কেন্দ্র" className="border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.center || ''} onChange={(e) => setSmartVoterData({...smartVoterData, center: e.target.value})} />
                    </div>
                    <input type="text" placeholder="নাম" className="w-full border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.name || ''} onChange={(e) => setSmartVoterData({...smartVoterData, name: e.target.value})} />
                    <input type="text" placeholder="পিতার নাম" className="w-full border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.fatherName || ''} onChange={(e) => setSmartVoterData({...smartVoterData, fatherName: e.target.value})} />
                    <input type="text" placeholder="মাতার নাম" className="w-full border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.motherName || ''} onChange={(e) => setSmartVoterData({...smartVoterData, motherName: e.target.value})} />
                    <input type="date" placeholder="জন্ম তারিখ" className="w-full border border-slate-200 p-3 rounded-xl text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-500 outline-none hover:border-teal-200 transition-all" value={smartVoterData.dob || ''} onChange={(e) => setSmartVoterData({...smartVoterData, dob: e.target.value})} />
                    <div className="flex gap-4 pt-2">
                      <button onClick={() => setSmartVoterModalOpen(false)} className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-all active:scale-95">বাতিল</button>
                      <button 
                        onClick={async () => {
                          const p105 = products.find(p => Number(p.id) === 105);
                          const price = calculatePrice(p105?.price ?? 50, p105);
                          if (userProfile.balance < price) {
                            alert('ইনসাফিসিয়েন্ট ব্যালেন্স!');
                            return;
                          }
                          const details = `Division: ${smartVoterData.division}\nDistrict: ${smartVoterData.district}\nSeat: ${smartVoterData.seat}\nUpazila: ${smartVoterData.upazila}\nUnion: ${smartVoterData.union}\nCenter: ${smartVoterData.center}\nName: ${smartVoterData.name}\nFather: ${smartVoterData.fatherName}\nMother: ${smartVoterData.motherName}\nDOB: ${smartVoterData.dob}`;
                          const success = await handlePlacePremiumOrder(105, details);
                          if (success) {
                            setSmartVoterData({});
                          }
                        }} 
                        disabled={isPlacingOrder || !smartVoterData.name || !smartVoterData.dob}
                        className="flex-1 py-3 bg-teal-600 text-white rounded-xl font-bold hover:bg-teal-700 shadow-lg shadow-teal-500/20 transition-all disabled:opacity-50 active:scale-95"
                      >
                        {isPlacingOrder ? 'অর্ডার হচ্ছে...' : `অনুসন্ধান করুন (৳${calculatePrice(products.find(p => Number(p.id) === 105)?.price ?? 50, products.find(p => Number(p.id) === 105))})`}
                      </button>
                    </div>
                  </>
                );
              })()}
            </motion.div>
          </div>

            )}
      {/* Demo View Modal */}
      <AnimatePresence>
        {showDemoModal && selectedProduct?.demoUrl && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/80">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-900/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-500">
                    <Eye className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Service Demo / ডেমো</h3>
                    <p className="text-xs text-slate-400">{selectedProduct.titleBn} ({selectedProduct.titleEn})</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowDemoModal(false)}
                  className="p-2 hover:bg-slate-800 rounded-full transition-all text-slate-400 hover:text-white"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-auto p-4 bg-slate-950 flex items-center justify-center custom-scrollbar">
                {selectedProduct.demoFileType === 'pdf' ? (
                  <iframe 
                    src={selectedProduct.demoUrl} 
                    className="w-full h-full min-h-[60vh] rounded-xl"

                    title="Service Demo PDF"
                  />
                ) : (
                  <img 
                    src={selectedProduct.demoUrl} 
                    alt="Service Demo" 
                    className="max-w-full h-auto rounded-xl shadow-2xl"
                    referrerPolicy="no-referrer"
                  />
            )}
              </div>

              <div className="p-6 border-t border-slate-800 bg-slate-900/50 flex justify-end gap-3">
                <button 
                  onClick={() => {
                    const safeTitle = (selectedProduct.titleEn || selectedProduct.titleBn).replace(/[^a-z0-9]/gi, '_').toLowerCase();
                    const ext = selectedProduct.demoUrl.split('.').pop()?.split('?')[0] || 'file';
                    downloadFile(selectedProduct.demoUrl, `${safeTitle}_demo.${ext}`);
                  }}
                  className="px-8 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95 flex items-center gap-2"
                >
                  <Download className="w-5 h-5" />
                  Download / ডাউনলোড
                </button>
                <button 
                  onClick={() => setShowDemoModal(false)}
                  className="px-8 py-3 bg-slate-800 text-white rounded-xl font-bold hover:bg-slate-700 transition-all active:scale-95"
                >
                  Close / বন্ধ করুন
                </button>
              </div>
            </motion.div>
          </div>
            )}
      </AnimatePresence>

      {/* In-App Document Preview Modal (No new tab, no browser history leak) */}
      <AnimatePresence>
        {previewModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPreviewModal(null)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 z-10"
            >
              {/* Header */}
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/90 no-print">
                <div className="flex items-center gap-3 min-w-0">
                  {/* Left Side Prominent Download Icon Button */}
                  <button
                    onClick={async () => {
                      if (previewModal.nidData) {
                        const el = document.getElementById('nid-card-container');
                        if (el) await downloadNidCardPdf(el, previewModal.nidData.nationalId);
                      } else if (previewModal.tinData) {
                        const el = document.getElementById('tin-certificate-container');
                        if (el) await downloadTinCertificatePdf(el, previewModal.tinData.tin);
                      } else if (previewModal.serverCopyData) {
                        const el = document.getElementById('server-copy-container');
                        if (el) await downloadServerCopyPdf(el, previewModal.serverCopyData.nationalId);
                      } else {
                        await handleSecureDownload(previewModal.order, previewModal.order.resultFile ? 'resultFile' : 'successLink');
                      }
                    }}
                    disabled={downloadingOrderId === previewModal.order.id}
                    className="h-11 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white flex items-center gap-2 flex-shrink-0 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer group disabled:opacity-50"

                    title="মূল ফাইল সরাসরি ডাউনলোড করুন (Download Original File)"
                  >
                    {downloadingOrderId === previewModal.order.id ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Download className="w-5 h-5 group-hover:scale-110 transition-transform" />
            )}
                    <span className="font-bold text-xs sm:text-sm">
                      {(previewModal.nidData || previewModal.tinData || previewModal.serverCopyData) ? 'PDF ডাউনলোড' : 'ডাউনলোড করুন'}
                    </span>
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-slate-900 text-sm sm:text-base truncate">{previewModal.title}</h3>
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                        {previewModal.nidData ? 'অফিশিয়াল এনআইডি কার্ড' : previewModal.tinData ? 'অফিশিয়াল ই-টিন সার্টিফিকেট' : previewModal.serverCopyData ? 'অফিশিয়াল সার্ভার কপি' : 'ফাইল প্রিভিউ'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-slate-500 hidden sm:inline">বাম পাশের সবুজ বাটনে ক্লিক করে মূল PDF ডাউনলোড করুন</span>
                    </div>
                  </div>
                </div>

                {/* Right Side Actions */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  {previewModal.nidData && (
                    <button
                      onClick={() => {
                        const current = previewModal.nidData?.nidAddressLine || '';
                        setNidAddressInput(current);
                        setIsEditingNidAddress((prev) => !prev);
                      }}
                      className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-blue-200 shadow-sm"
                      title="কার্ডের পিছনের ঠিকানা সংশোধন করুন"
                    >
                      <Edit3 className="w-4 h-4 text-blue-600" />
                      <span className="hidden sm:inline">ঠিকানা সংশোধন</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (previewModal.nidData || previewModal.tinData || previewModal.serverCopyData) {
                        window.print();
                      } else {
                        const iframe = document.getElementById('preview-iframe') as HTMLIFrameElement;
                        if (iframe && iframe.contentWindow) {
                          iframe.contentWindow.print();
                        } else {
                          window.print();
                        }
                      }
                    }}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"

                    title="প্রিন্ট করুন"
                  >
                    <Printer className="w-4 h-4" />
                    <span className="hidden sm:inline">প্রিন্ট</span>
                  </button>
                  <button
                    onClick={async () => {
                      if (previewModal.nidData) {
                        const el = document.getElementById('nid-card-container');
                        if (el) await downloadNidCardPdf(el, previewModal.nidData.nationalId);
                      } else if (previewModal.tinData) {
                        const el = document.getElementById('tin-certificate-container');
                        if (el) await downloadTinCertificatePdf(el, previewModal.tinData.tin);
                      } else if (previewModal.serverCopyData) {
                        const el = document.getElementById('server-copy-container');
                        if (el) await downloadServerCopyPdf(el, previewModal.serverCopyData.nationalId);
                      } else {
                        await handleSecureDownload(previewModal.order, previewModal.order.resultFile ? 'resultFile' : 'successLink');
                      }
                    }}
                    disabled={downloadingOrderId === previewModal.order.id}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer disabled:opacity-50"

                    title="ডাউনলোড করুন"
                  >
                    {downloadingOrderId === previewModal.order.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
            )}
                    <span className="hidden sm:inline">ডাউনলোড</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsEditingNidAddress(false);
                      setPreviewModal(null);
                    }}
                    className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-all cursor-pointer"

                    title="বন্ধ করুন"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Informational Guidance Banner */}
              <div className="bg-emerald-50 border-b border-emerald-100 px-4 py-2 flex items-center justify-between gap-2 text-xs text-emerald-800 no-print">
                <div className="flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                  <span>
                    {previewModal.nidData ? (
                      <><strong>টিপস:</strong> নিচের আসল এনআইডি কার্ডটি PDF হিসেবে সেভ করতে সবুজ <strong>&quot;মূল PDF ডাউনলোড করুন&quot;</strong> অথবা <strong>&quot;প্রিন্ট&quot;</strong> বাটনে ক্লিক করুন।</>
                    ) : previewModal.tinData ? (
                      <><strong>টিপস:</strong> নিচের অফিশিয়াল টিন (TIN) সার্টিফিকেটটি PDF হিসেবে সেভ করতে সবুজ <strong>&quot;মূল PDF ডাউনলোড করুন&quot;</strong> অথবা <strong>&quot;প্রিন্ট&quot;</strong> বাটনে ক্লিক করুন।</>
                    ) : previewModal.serverCopyData ? (
                      <><strong>টিপস:</strong> নিচের এনআইডি সার্ভার কপিটি PDF হিসেবে সেভ করতে সবুজ <strong>&quot;মূল PDF ডাউনলোড করুন&quot;</strong> অথবা <strong>&quot;প্রিন্ট&quot;</strong> বাটনে ক্লিক করুন।</>
                    ) : (
                      <><strong>টিপস:</strong> কোনো &apos;index&apos; ফাইল ছাড়া সরাসরি মূল ফাইল (PDF/AI/ZIP) ডাউনলোড করতে উপরের বা বাম পাশের সবুজ বাটনে ক্লিক করুন।</>
                    )}
                  </span>
                </div>
              </div>

              {/* Inline Address Edit Panel */}
              {previewModal.nidData && isEditingNidAddress && (
                <div className="bg-blue-50/90 border-b border-blue-200 px-5 py-3.5 no-print flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-bold text-blue-900 mb-1">
                      কার্ডের পিছনের ঠিকানা সংশোধন করুন:
                    </label>
                    <input
                      type="text"
                      value={nidAddressInput}
                      onChange={(e) => setNidAddressInput(e.target.value)}
                      placeholder="যেমন: গ্রাম/রাস্তা: আন্দিকুমড়া, শেরুয়া, ডাকঘর: শেরপুর - ৫৮৪০, শেরপুর, বগুড়া"
                      className="w-full text-xs px-3 py-2 bg-white border border-blue-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
                    />
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-center mt-1 sm:mt-4">
                    <button
                      disabled={isSavingNidAddress}
                      onClick={async () => {
                        if (!previewModal || !previewModal.nidData) return;
                        setIsSavingNidAddress(true);
                        try {
                          const updatedAddress = nidAddressInput.trim();
                          const updatedNidData: NidCardData = {
                            ...previewModal.nidData,
                            nidAddressLine: updatedAddress
                          };

                          const resultFilePayload = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(updatedNidData, null, 2));

                          let updatedData = previewModal.order.data;
                          if (updatedData) {
                            const firstBrace = updatedData.indexOf('{');
                            const lastBrace = updatedData.lastIndexOf('}');
                            if (firstBrace !== -1 && lastBrace > firstBrace) {
                              try {
                                const parsed = JSON.parse(updatedData.slice(firstBrace, lastBrace + 1));
                                if (parsed.result) {
                                  parsed.result.nidAddressLine = updatedAddress;
                                } else {
                                  parsed.nidAddressLine = updatedAddress;
                                }
                                if (parsed.pdfUrl && parsed.pdfUrl.startsWith('data:application/json')) {
                                  parsed.pdfUrl = resultFilePayload;
                                }
                                updatedData = updatedData.slice(0, firstBrace) + JSON.stringify(parsed, null, 2);
                              } catch {}
                            }
                          }

                          let targetOrderId = previewModal.order.id;
                          if (!targetOrderId || targetOrderId === 'new' || targetOrderId.startsWith('nid_')) {
                            const nidToMatch = previewModal.nidData.nationalId || targetOrderId.replace(/^nid_/, '');
                            const matchedOrder = orders.find((o) =>
                              o.serviceId === 104 &&
                              o.status === 'completed' &&
                              ((nidToMatch && o.data?.includes(nidToMatch)) || (previewModal.order.data && o.data === previewModal.order.data))
                            );
                            if (matchedOrder?.id) {
                              targetOrderId = matchedOrder.id;
                            }
                          }

                          if (targetOrderId && targetOrderId !== 'new' && !targetOrderId.startsWith('nid_')) {
                            await setDoc(
                              doc(db, 'orders', targetOrderId),
                              {
                                resultFile: resultFilePayload,
                                data: updatedData
                              },
                              { merge: true }
                            );
                          }

                          setPreviewModal({
                            ...previewModal,
                            nidData: updatedNidData,
                            order: {
                              ...previewModal.order,
                              id: targetOrderId,
                              resultFile: resultFilePayload,
                              data: updatedData
                            }
                          });
                          setIsEditingNidAddress(false);
                        } catch (err: any) {
                          alert('ঠিকানা সেভ করতে সমস্যা হয়েছে: ' + (err?.message || err));
                        } finally {
                          setIsSavingNidAddress(false);
                        }
                      }}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSavingNidAddress ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                      <span>সংরক্ষণ করুন</span>
                    </button>
                    <button
                      onClick={() => setIsEditingNidAddress(false)}
                      className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold transition-all cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                </div>
              )}

              {/* Content Body */}
              <div className="flex-1 p-3 sm:p-4 bg-slate-900/5 min-h-[500px] overflow-auto flex items-center justify-center relative">
                {previewModal.nidData ? (
                  <NidCardPreview
                    data={previewModal.nidData}
                    autoDownload={previewModal.autoDownload}
                  />
                ) : previewModal.tinData ? (
                  <TinCertificatePreview
                    data={previewModal.tinData}
                    autoDownload={previewModal.autoDownload}
                  />
                ) : previewModal.serverCopyData ? (
                  <ServerCopyPreview
                    data={previewModal.serverCopyData}
                    autoDownload={previewModal.autoDownload}
                  />
                ) : previewModal.isImage ? (
                  <div className="relative max-h-[75vh] w-auto flex items-center justify-center">
                    {/* Floating Download Button on Top-Left */}
                    <div className="absolute top-3 left-3 z-30">
                      <button
                        onClick={() => handleSecureDownload(previewModal.order, previewModal.order.resultFile ? 'resultFile' : 'successLink')}
                        disabled={downloadingOrderId === previewModal.order.id}
                        className="flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xl shadow-black/30 border border-emerald-400/30 transition-all cursor-pointer active:scale-95"
                      >
                        <Download className="w-4 h-4" />
                        <span>ডাউনলোড করুন</span>
                      </button>
                    </div>
                    <img 
                      src={previewModal.url} 
                      alt="Document preview" 
                      className="max-h-[75vh] w-auto object-contain rounded-xl shadow-lg bg-white"
                    />
                  </div>
                ) : (
                  <div className="relative w-full h-[75vh] rounded-xl overflow-hidden border border-slate-200 bg-slate-900 shadow-sm">
                    {/* Floating Download Button on Top-Left */}
                    <div className="absolute top-3 left-3 z-30">
                      <button
                        onClick={() => handleSecureDownload(previewModal.order, previewModal.order.resultFile ? 'resultFile' : 'successLink')}
                        disabled={downloadingOrderId === previewModal.order.id}
                        className="flex items-center gap-2 px-3.5 py-2 bg-emerald-600/95 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold shadow-xl shadow-black/40 border border-white/20 transition-all cursor-pointer backdrop-blur-md active:scale-95 hover:scale-105"
                      >
                        <Download className="w-4 h-4" />
                        <span>ডাউনলোড করুন</span>
                      </button>
                    </div>
                    <iframe 
                      id="preview-iframe"
                      src={previewModal.url} 

                      title="Document preview" 
                      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
                      className="w-full h-full border-0 bg-white"
                    />
                  </div>
            )}
              </div>
            </motion.div>
          </div>
            )}
      </AnimatePresence>

      {isAdmin && onBackToAdmin && (
        <button 
          onClick={onBackToAdmin}
          className="fixed top-4 right-4 z-[100] bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold shadow-lg hover:bg-indigo-700 transition-all flex items-center gap-2"
        >
          <LayoutDashboard className="w-4 h-4" />
          Back to Admin
        </button>
            )}
    </div>
  );
};

export default UserPanel;
