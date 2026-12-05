import React, { useState, useRef, useEffect } from 'react';
import html2canvas from 'html2canvas';
import bwipjs from 'bwip-js';
import { 
  LayoutDashboard, 
  Users, 
  ShoppingBag, 
  Settings, 
  Bell, 
  Search, 
  Menu, 
  X, 
  TrendingUp, 
  DollarSign, 
  Package, 
  ArrowUpRight, 
  ArrowDownRight,
  LogOut,
  ChevronRight,
  MoreVertical,
  FileText,
  CreditCard,
  Server,
  ShieldCheck,
  MapPin,
  Baby,
  PhoneCall,
  Hash,
  Key,
  Info,
  Smartphone,
  Globe,
  HeartHandshake,
  FileSearch,
  Stethoscope,
  GraduationCap,
  UserCheck,
  Zap,
  AlertTriangle,
  Landmark,
  LogIn,
  History,
  Wallet,
  Clock,
  CheckCircle,
  XCircle,
  Plus,
  Send,
  LayoutGrid,
  User
} from 'lucide-react';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area 
} from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  deleteDoc,
  serverTimestamp,
  getDocs,
  FirebaseUser,
  Timestamp,
  orderBy,
  limit,
  writeBatch
} from './firebase';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

const handleFirestoreError = (error: unknown, operationType: OperationType, path: string | null) => {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email || undefined,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Mock Data
const salesData = [
  { name: 'Jan', sales: 4000, revenue: 2400 },
  { name: 'Feb', sales: 3000, revenue: 1398 },
  { name: 'Mar', sales: 2000, revenue: 9800 },
  { name: 'Apr', sales: 2780, revenue: 3908 },
  { name: 'May', sales: 1890, revenue: 4800 },
  { name: 'Jun', sales: 2390, revenue: 3800 },
  { name: 'Jul', sales: 3490, revenue: 4300 },
];

const recentUsers = [
  { id: 1, name: 'Sarah Johnson', email: 'sarah@example.com', role: 'Admin', status: 'Active', avatar: 'https://picsum.photos/seed/sarah/40/40' },
  { id: 2, name: 'Michael Chen', email: 'michael@example.com', role: 'Editor', status: 'Inactive', avatar: 'https://picsum.photos/seed/michael/40/40' },
  { id: 3, name: 'Emma Wilson', email: 'emma@example.com', role: 'User', status: 'Active', avatar: 'https://picsum.photos/seed/emma/40/40' },
  { id: 4, name: 'David Smith', email: 'david@example.com', role: 'User', status: 'Active', avatar: 'https://picsum.photos/seed/david/40/40' },
];

const stats = [
  { label: 'Total Revenue', value: '$45,231.89', change: '+20.1%', icon: DollarSign, color: 'text-emerald-600', bg: 'bg-emerald-100' },
  { label: 'Subscriptions', value: '+2,350', change: '+180.1%', icon: Users, color: 'text-blue-600', bg: 'bg-blue-100' },
  { label: 'Sales', value: '+12,234', change: '+19%', icon: ShoppingBag, color: 'text-purple-600', bg: 'bg-purple-100' },
  { label: 'Active Now', value: '+573', change: '+201', icon: TrendingUp, color: 'text-orange-600', bg: 'bg-orange-100' },
];

import { UserProfile, Order, Product, GlobalSettings, TrashItem } from './types';
import { Login } from './components/Login';
import UserPanel from './components/UserPanel';
import AdminPanel from './components/AdminPanel';

const initialProducts: Product[] = [
  { id: 1, titleBn: 'Sign Copy Order', titleEn: 'Sign Copy Order', category: 'NID', icon: FileText, color: 'bg-blue-500', price: 40, isActive: true, options: [{ name: 'FORM_NO', price: 40 }, { name: 'NID_NO', price: 40 }, { name: 'VOTER_NO', price: 40 }, { name: 'BIRTH_NO', price: 40 }], defaultData: `NID Number:
Birth Date:
Voter Number (if any):` },
  { id: 2, titleBn: 'NID Copy Order', titleEn: 'NID Copy Order', category: 'NID', icon: CreditCard, color: 'bg-indigo-500', price: 50, isActive: true, options: [{ name: 'FORM_NO', price: 50 }, { name: 'NID_NO', price: 50 }, { name: 'VOTER_NO', price: 50 }, { name: 'BIRTH_NO', price: 50 }], defaultData: `NID Number:
Birth Date:` },
  { id: 3, titleBn: 'Official Server Copy', titleEn: 'Official Server Copy', category: 'Server', icon: Server, color: 'bg-slate-700', price: 80, isActive: true, options: [{ name: 'FORM_NO', price: 80 }, { name: 'NID_NO', price: 80 }, { name: 'VOTER_NO', price: 80 }, { name: 'BIRTH_NO', price: 80 }], defaultData: `NID Number:
Birth Date:` },
  { id: 4, titleBn: 'TIN Certificate Order', titleEn: 'TIN Certificate Order', category: 'Tax', icon: FileText, color: 'bg-orange-500', price: 100, isActive: true },
  { id: 5, titleBn: 'Biometric Order', titleEn: 'Biometric Order', category: 'Biometric', icon: ShieldCheck, color: 'bg-pink-500', price: 200, isActive: true, options: [{ name: 'Grameenphone', price: 100 }, { name: 'Banglalink', price: 100 }, { name: 'Robi', price: 100 }, { name: 'Airtel', price: 100 }, { name: 'Teletalk', price: 100 }], defaultData: `Name:
NID Number:
Mobile Number:
Operator:
Father's Name:
Mother's Name:` },
  { id: 6, titleBn: 'Location Order', titleEn: 'Location Order', category: 'Location', icon: MapPin, color: 'bg-slate-800', price: 300, isActive: true },
  { id: 7, titleBn: 'New Birth Registration', titleEn: 'New Birth Registration', category: 'Government', icon: Baby, color: 'bg-cyan-500', price: 1200, isActive: true, options: [{ name: 'Ministry', price: 1200 }], defaultData: `• Name (English):*
• Father's Name:*
• Mother's Name:*
• Date of Birth:*
• Gender:*
• Birth Place:*
• Permanent Address:*
• Present Address:*` },
  { id: 8, titleBn: 'Call List Order', titleEn: 'Call List Order', category: 'Biometric', icon: PhoneCall, color: 'bg-orange-600', price: 750, isActive: true, options: [{ name: '3 Months Call List', price: 750 }, { name: '6 Months Call List', price: 1200 }], defaultData: `Call List Format* ↩️
✅ One Copy Photo
⚠️Name:
⚠️Father's Name:
⚠️Mother's Name:
⚠️Village:
⚠️Union:
⚠️Upazila: 
⚠️District:
⚠️Division:
⚠️Voter Registration Year:
⚠️Birth Registration Number (If any):
*🚫With any 1 Voter ID (if available)*` },
  { id: 9, titleBn: 'NID to All Number', titleEn: 'NID to All Number', category: 'NID', icon: Hash, color: 'bg-indigo-600', price: 500, isActive: true },
  { id: 10, titleBn: 'NID Password Change', titleEn: 'NID Password Change', category: 'NID', icon: Key, color: 'bg-pink-600', price: 220, isActive: true },
  { id: 11, titleBn: 'Name Address NID', titleEn: 'Name Address NID', category: 'NID', icon: UserCheck, color: 'bg-blue-600', price: 350, isActive: true },
  { id: 12, titleBn: 'INFO Order', titleEn: 'INFO Order', category: 'Biometric', icon: Info, color: 'bg-sky-500', price: 1150, isActive: true, options: [{ name: 'Bkash', price: 900 }, { name: 'Nagad', price: 1150 }, { name: 'Bkash Agent', price: 950 }, { name: 'BKash Merchant', price: 1000 }], defaultData: `Name:
Mobile Number:
Required Info:
NID Number (If any):` },
  { id: 13, titleBn: 'Original Smart Card Order', titleEn: 'Original Smart Card Order', category: 'NID', icon: Smartphone, color: 'bg-blue-700', price: 3800, isActive: true, options: [{ name: 'New Smart Card Print', price: 3300 }, { name: 'Reprint Smart Card', price: 3800 }], defaultData: `Smart Card Info:
Your WhatsApp Number:
Courier Address:
Receiver Name:
Receiver Number:
District:
Thana:
Union:` },
  { id: 14, titleBn: 'Passport SB Copy', titleEn: 'Passport SB Copy', category: 'Passport', icon: Globe, color: 'bg-indigo-700', price: 800, isActive: true, options: [{ name: 'MRP Passport SB Copy', price: 500 }, { name: 'E Passport SB Copy', price: 800 }], defaultData: `Passport Number:
NID Number:
Name:` },
  { id: 15, titleBn: 'Passport Main Copy', titleEn: 'Passport Main Copy', category: 'Passport', icon: Globe, color: 'bg-sky-700', price: 1200, isActive: true, options: [{ name: 'MRP Passport Main Copy', price: 1000 }, { name: 'E Passport Main Copy', price: 1200 }], defaultData: `Passport Number:
NID Number:
Name:` },
  { id: 16, titleBn: 'Disability Card', titleEn: 'Disability Card', category: 'Social', icon: HeartHandshake, color: 'bg-slate-900', price: 1250, isActive: true },
  { id: 17, titleBn: 'Lost Birth Certificate', titleEn: 'Lost Birth Certificate', category: 'Government', icon: FileSearch, color: 'bg-orange-400', price: 30, isActive: true },
  { id: 18, titleBn: 'Lost Death Certificate', titleEn: 'Lost Death Certificate', category: 'Government', icon: FileSearch, color: 'bg-red-500', price: 30, isActive: true },
  { id: 19, titleBn: 'Nickname Form', titleEn: 'Nickname Form', category: 'Certificate', icon: FileText, color: 'bg-slate-500', price: 150, isActive: true, options: [{ name: 'PDF (Bengali)', price: 300 }, { name: 'PDF (English)', price: 300 }, { name: 'Word File (Bengali)', price: 400 }, { name: 'Word File (English)', price: 400 }], defaultData: `Name:
Father's Name:
Mother's Name:
Address:` },
  { id: 20, titleBn: 'PSC Certificate Vector', titleEn: 'PSC Certificate Vector', category: 'Certificate', icon: GraduationCap, color: 'bg-indigo-400', price: 150, isActive: true, options: [{ name: 'Vector File', price: 150 }], defaultData: `Roll Number:
Registration Number:
Year:
Board:` },
  { id: 21, titleBn: 'Vaccine Card Vector', titleEn: 'Vaccine Card Vector', category: 'Certificate', icon: Stethoscope, color: 'bg-blue-400', price: 150, isActive: true, options: [{ name: 'PDF', price: 150 }, { name: 'Vector File', price: 150 }], defaultData: `Child Name:
Father's Name:
Mother's Name:
Birth Date:` },
  { id: 22, titleBn: 'Unofficial Server Copy', titleEn: 'Unofficial Server Copy', category: 'Server', icon: Server, color: 'bg-slate-600', price: 30, isActive: true, options: [{ name: 'Server Copy Type 1', price: 30 }, { name: 'Server Copy Type 2', price: 30 }], defaultData: `NID Number:
Birth Date:` },
  { id: 23, titleBn: 'NID Correction Copy', titleEn: 'NID Correction Copy', category: 'NID', icon: CreditCard, color: 'bg-indigo-400', price: 150, isActive: true },
  { id: 24, titleBn: 'Passport Information', titleEn: 'Passport Information', category: 'Passport', icon: FileSearch, color: 'bg-teal-600', price: 500, isActive: true, options: [{ name: 'MRP Passport Information', price: 500 }, { name: 'E Passport Information', price: 500 }], defaultData: `Passport Number:
NID Number:
Name:` },
  { id: 25, titleBn: 'TIN Certificate Correction', titleEn: 'TIN Certificate Correction', category: 'Tax', icon: FileText, color: 'bg-orange-500', price: 150, isActive: true, defaultData: `TIN Number:
Correction Details:` },
  { id: 26, titleBn: 'Tax Return', titleEn: 'Tax Return', category: 'Tax', icon: Landmark, color: 'bg-emerald-600', price: 500, isActive: true, requiresFileUpload: true, instructions: 'Please upload your Tax file.' },
  { id: 27, titleBn: 'TIN Certificate Cancellation', titleEn: 'TIN Certificate Cancellation', category: 'Tax', icon: XCircle, color: 'bg-red-500', price: 250, isActive: true, defaultData: `TIN Number:
NID Number:
Reason for Cancellation:` },
  { id: 28, titleBn: 'TIN রিটার্ন ভেরিফিকেশন', titleEn: 'TIN Return Verification', category: 'Tax', icon: FileText, color: 'bg-emerald-600', price: 10, isActive: true, defaultData: `TIN নম্বর:
Assessment Year:` },
  { id: 29, titleBn: 'কম্পিউটার সার্টিফিকেট', titleEn: 'Computer Certificate', category: 'Certificate', icon: GraduationCap, iconName: 'GraduationCap', color: 'bg-emerald-700', price: 1500, isActive: true, options: [{ name: 'অফিসিয়াল (Official)', price: 3000 }, { name: 'আন অফিসিয়াল (Unofficial)', price: 1500 }], requiresFileUpload: true, instructions: 'ছবি আপলোড করতে হবে (বাধ্যতামূলক) / Photo upload is mandatory', defaultData: `ভোটার আইডি বা জন্ম নিবন্ধন নম্বর (Voter ID or Birth Certificate No):
পুরো নাম (English Full Name):
পিতার নাম (Father's Name):
মাতার নাম (Mother's Name):` },
  { id: 101, titleBn: 'Auto Sign Copy', titleEn: 'Auto Sign Copy', category: 'PREMIUM', icon: FileText, color: 'bg-orange-500', price: 60, isActive: true, defaultData: 'NID Number:' },
  { id: 102, titleBn: 'Info Verification', titleEn: 'Info Verification', category: 'PREMIUM', icon: Search, color: 'bg-emerald-500', price: 5, isActive: true, options: [{ name: 'Biometric Checker', price: 5 }, { name: 'NID/PIN', price: 5 }, { name: 'Birth (BRN)', price: 5 }, { name: 'Mobile Number', price: 5 }, { name: 'Form Number', price: 5 }], defaultData: 'Number:' },
  { id: 103, titleBn: 'ছবি বের করুন', titleEn: 'Photo Extraction', category: 'PREMIUM', icon: User, color: 'bg-blue-600', price: 85, isActive: true, defaultData: 'এনআইডি নম্বর:\nজন্ম তারিখ (YYYY-MM-DD):' },
  { id: 104, titleBn: 'অটো এনআইডি', titleEn: 'Auto NID', category: 'PREMIUM', icon: CreditCard, color: 'bg-purple-600', price: 100, isActive: true, defaultData: 'এনআইডি নম্বর:\nজন্ম তারিখ (YYYY-MM-DD):' },
  { id: 105, titleBn: 'স্মার্ট ভোটার অনুসন্ধান', titleEn: 'Smart Voter Search', category: 'PREMIUM', icon: UserCheck, color: 'bg-teal-600', price: 50, isActive: true },
  { id: 111, titleBn: 'ভোটার লিস্ট ডাউনলোড', titleEn: 'Voter List Download', category: 'PREMIUM', icon: FileSearch, iconName: 'FileSearch', color: 'bg-indigo-600', price: 50, isActive: true, defaultData: 'আসন বা ভোটার এলাকার নাম:' },
  { id: 112, titleBn: 'টিন সার্টিফিকেট (TIN)', titleEn: 'TIN Certificate', category: 'PREMIUM', icon: FileText, iconName: 'FileText', color: 'bg-orange-600', price: 50, isActive: true, defaultData: 'TIN Number:' },
  { id: 113, titleBn: 'NID User Pass Set', titleEn: 'NID User Pass Set', category: 'PREMIUM', icon: Key, iconName: 'Lock', color: 'bg-purple-600', price: 100, isActive: true, defaultData: 'NID Number:\nDOB (YYYY-MM-DD):' },
  { id: 114, titleBn: 'সার্ভার কপি (অফিশিয়াল)', titleEn: 'Server Copy Official', category: 'PREMIUM', icon: FileText, iconName: 'FileText', color: 'bg-teal-600', price: 35, isActive: true, defaultData: 'এনআইডি নম্বর:\nজন্ম তারিখ (YYYY-MM-DD):' },
  { id: 115, titleBn: 'NID to TIN Checker', titleEn: 'NID to TIN Checker', category: 'PREMIUM', icon: FileSearch, iconName: 'FileSearch', color: 'bg-amber-600', price: 50, isActive: true, defaultData: 'NID Number:' },
  { id: 116, titleBn: 'নগদ পিন রিসেট', titleEn: 'Nagad PIN Reset', category: 'PREMIUM', icon: Key, iconName: 'Key', color: 'bg-orange-600', price: 100, isActive: true, defaultData: 'Mobile Number:' }
];

export default function App() {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('theme');
    return saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode(prev => !prev);

  const [user, setUser] = useState<FirebaseUser | any | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isAdminViewingUserPanel, setIsAdminViewingUserPanel] = useState(false);
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      const cached = localStorage.getItem('cached_admin_orders');
      if (cached) return JSON.parse(cached);
    } catch (_) {}
    return [];
  });
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const cached = localStorage.getItem('cached_portal_products');
      if (cached) {
        const parsed = JSON.parse(cached) as Product[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(cp => {
            const base = initialProducts.find(ip => Number(ip.id) === Number(cp.id));
            return {
              ...(base || {}),
              ...cp,
              icon: base?.icon || FileText,
            } as Product;
          });
        }
      }
    } catch (_) {}
    return initialProducts;
  });

  useEffect(() => {
    if (userProfile?.themeColor) {
      document.documentElement.style.setProperty('--primary-color', userProfile.themeColor);
    } else {
      document.documentElement.style.setProperty('--primary-color', '#10b981');
    }
  }, [userProfile?.themeColor]);

  useEffect(() => {
    const trackSessionAndHistory = async () => {
      if (!user || loading) return;

      const uid = user.uid;
      const userAgent = navigator.userAgent;
      const ip = '103.234.203.55'; 

      let sessionId = localStorage.getItem(`sessionId_${uid}`);
      if (!sessionId) {
        sessionId = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
        localStorage.setItem(`sessionId_${uid}`, sessionId);

        // Record in sessions
        try {
          await setDoc(doc(db, 'sessions', sessionId), {
            uid,
            active: true,
            userAgent,
            ip,
            createdAt: serverTimestamp(),
            lastSeen: serverTimestamp()
          });

          // Record in login history
          await addDoc(collection(db, 'login_history'), {
            uid,
            userAgent,
            ip,
            timestamp: serverTimestamp()
          });
        } catch (err: any) {
          console.warn("Notice recording session in 'sessions' or 'login_history':", err?.message || err);
        }
      } else {
        // Update last seen
        try {
          await updateDoc(doc(db, 'sessions', sessionId), {
            lastSeen: serverTimestamp()
          });
        } catch (err) {
          // If session doc doesn't exist, recreate it
          try {
            await setDoc(doc(db, 'sessions', sessionId), {
              uid,
              active: true,
              userAgent,
              ip,
              createdAt: serverTimestamp(),
              lastSeen: serverTimestamp()
            });
          } catch (e: any) {
            console.warn("Notice updating session in 'sessions':", e?.message || e);
          }
        }
      }

      // Listen for session inactivation
      if (sessionId) {
        const unsubSession = onSnapshot(doc(db, 'sessions', sessionId), (docSnap) => {
          if (docSnap.exists() && docSnap.data().active === false) {
            handleSignOut();
            alert('Your session has been terminated from another device.');
          }
        }, (error) => {
           console.warn('Session listener error in App.tsx (collection sessions):', error);
        });
        return unsubSession;
      }
    };

    let sessionUnsub: (() => void) | undefined;
    if (user && !loading) {
      trackSessionAndHistory().then(unsub => {
        if (typeof unsub === 'function') sessionUnsub = unsub;
      });
    }

    return () => {
      if (sessionUnsub) sessionUnsub();
    };
  }, [user, loading]);
  const [trashItems, setTrashItems] = useState<TrashItem[]>(() => {
    try {
      const cached = localStorage.getItem('cached_admin_trash');
      if (cached) return JSON.parse(cached);
    } catch (_) {}
    return [];
  });
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState({ title: '', message: '' });
  const initializationRef = useRef({
    products: false,
    admin: false,
    settings: false,
    synced: false
  });
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>({ 
    premiumUnlockFee: 500, 
    isPremiumFeatureActive: true, 
    isServiceManagementActive: true,
    bkashNumber: '',
    nagadNumber: '',
    rocketNumber: '',
    whatsappGroupLink: '',
    whatsappSupportNumber: '',
    isTelegramNotifyActive: false,
    isWhatsappNotifyActive: false,
    siteName: 'All Services',
    siteDescription: 'PLATFORM',
    logoUrl: ''
  });

  const updateGlobalSettings = async (updates: Partial<GlobalSettings>) => {
    try {
      const settingsRef = doc(db, 'settings', 'general');
      await setDoc(settingsRef, updates, { merge: true });
      setGlobalSettings(prev => {
        const next = { ...prev, ...updates };
        try {
          localStorage.setItem('global_settings', JSON.stringify(next));
          localStorage.setItem('global_settings_ts', String(Date.now()));
        } catch (_) {}
        return next;
      });
    } catch (error) {
      console.error('Error updating global settings:', error);
      alert('Failed to update settings.');
    }
  };

  const handleSignOut = async () => {
    try {
      if (user?.uid) {
        localStorage.removeItem(`sessionId_${user.uid}`);
      }
      await signOut(auth);
      localStorage.removeItem('demo_session');
      setUser(null);
      setUserProfile(null);
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  useEffect(() => {
    // Update Document Title
    const siteTitle = globalSettings.siteName || 'All Services';
    const siteDesc = globalSettings.siteDescription || 'PLATFORM';
    document.title = `${siteTitle} | ${siteDesc}`;

    // Update Favicon
    if (globalSettings.logoUrl) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = globalSettings.logoUrl;
    }
  }, [globalSettings.siteName, globalSettings.siteDescription, globalSettings.logoUrl]);

  useEffect(() => {
    // 1. Fetch global settings with short localStorage TTL to protect Firestore read quota
    const settingsRef = doc(db, 'settings', 'general');
    const cachedSettings = localStorage.getItem('global_settings');
    const cachedTs = Number(localStorage.getItem('global_settings_ts') || '0');
    const isFreshCache = Boolean(cachedSettings && Date.now() - cachedTs < 120000);

    if (cachedSettings) {
      try {
        setGlobalSettings(JSON.parse(cachedSettings));
        initializationRef.current.settings = true;
      } catch (_) {}
    }

    const fetchSettings = async () => {
      if (isFreshCache) return;
      try {
        const docSnap = await getDoc(settingsRef);
        if (docSnap.exists()) {
          const data = docSnap.data() as GlobalSettings;
          const settings = {
            ...data,
            premiumUnlockFee: data.premiumUnlockFee || 500,
            isPremiumFeatureActive: data.isPremiumFeatureActive ?? true,
            isServiceManagementActive: data.isServiceManagementActive ?? true,
            bkashNumber: data.bkashNumber || '',
            nagadNumber: data.nagadNumber || '',
            rocketNumber: data.rocketNumber || '',
            whatsappGroupLink: data.whatsappGroupLink || '',
            whatsappSupportNumber: data.whatsappSupportNumber || '',
            adminPhoneNumber: (data.adminPhoneNumber === '01811152997' ? '' : data.adminPhoneNumber) || '',
            smsGatewayToken: ''
          };
          setGlobalSettings(settings);
          try {
            localStorage.setItem('global_settings', JSON.stringify(settings));
            localStorage.setItem('global_settings_ts', String(Date.now()));
          } catch (_) {}
          initializationRef.current.settings = true;
        } else if (!initializationRef.current.settings) {
          initializationRef.current.settings = true;
          const initialSettings: GlobalSettings = { 
            premiumUnlockFee: 500, 
            isPremiumFeatureActive: true, 
            isServiceManagementActive: true,
            bkashNumber: '',
            nagadNumber: '',
            rocketNumber: '',
            whatsappGroupLink: '',
            whatsappSupportNumber: '',
            isTelegramNotifyActive: false,
            isWhatsappNotifyActive: false
          };
          await setDoc(settingsRef, initialSettings);
          setGlobalSettings(initialSettings);
          try {
            localStorage.setItem('global_settings', JSON.stringify(initialSettings));
            localStorage.setItem('global_settings_ts', String(Date.now()));
          } catch (_) {}
        }
      } catch (error: any) {
        const msg = String(error?.message || '').toLowerCase();
        if (error?.code === 'resource-exhausted' || msg.includes('quota')) {
          console.warn('Settings fetch quota notice (using cached settings):', error?.message || error);
        } else {
          console.warn('Settings fetch notice:', error?.message || error);
        }
      }
    };
    fetchSettings();

    // 2. Auth State Listener (Real Firebase Auth)
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        try {
          const docSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
          if (docSnap.exists()) {
            setUserProfile(docSnap.data() as UserProfile);
          } else if (firebaseUser.email) {
            const q = query(collection(db, 'users'), where('email', '==', firebaseUser.email));
            const querySnap = await getDocs(q);
            if (!querySnap.empty) {
              setUserProfile(querySnap.docs[0].data() as UserProfile);
            } else {
              const demoSession = localStorage.getItem('demo_session');
              if (demoSession) {
                try {
                  const session = JSON.parse(demoSession);
                  if (session.profile) setUserProfile(session.profile);
                } catch {
                  setUser(null);
                  setUserProfile(null);
                }
              } else {
                setUser(null);
                setUserProfile(null);
              }
            }
          } else {
            const demoSession = localStorage.getItem('demo_session');
            if (demoSession) {
              try {
                const session = JSON.parse(demoSession);
                if (session.profile) setUserProfile(session.profile);
              } catch {
                setUser(null);
                setUserProfile(null);
              }
            } else {
              setUser(null);
              setUserProfile(null);
            }
          }
        } catch (e: any) {
          const isQuota = e?.code === 'resource-exhausted' || e?.message?.toLowerCase()?.includes('quota');
          if (isQuota) {
            console.warn("User profile fetch quota notice (using cached session):", e?.message || e);
          } else {
            console.warn("User profile fetch notice:", e?.message || e);
          }
          const demoSession = localStorage.getItem('demo_session');
          if (demoSession) {
            try {
              const session = JSON.parse(demoSession);
              if (session.profile) setUserProfile(session.profile);
            } catch {
              setUser(null);
              setUserProfile(null);
            }
          } else {
            setUser(null);
            setUserProfile(null);
          }
        }
      } else {
        // If not authenticated via Firebase, check for demo session
        const demoSession = localStorage.getItem('demo_session');
        if (demoSession) {
          try {
            const session = JSON.parse(demoSession);
            const prof = session.profile;
            // Prevent unapproved users from restoring active session
            if (prof && prof.role === 'user' && prof.isApproved === false) {
              localStorage.removeItem('demo_session');
              setUser(null);
              setUserProfile(null);
            } else {
              setUser(session.user);
              setUserProfile(session.profile);
            }
          } catch (e) {
            setUser(null);
            setUserProfile(null);
          }
        } else {
          setUser(null);
          setUserProfile(null);
        }
      }
      setLoading(false);
    });

    return () => {
      unsubscribeAuth();
    };
  }, []);

  // 3. User Profile Real-time Sync (Crucial for Balance updates)
  useEffect(() => {
    // Prefer userProfile.uid (matches Firestore profile even when Firebase Auth session differs), fallback to user.uid
    const currentUid = userProfile?.uid || user?.uid;
    const currentEmail = (userProfile?.email || user?.email || '').trim().toLowerCase();
    if (!currentUid && !currentEmail) return;

    const applyLatestProfile = (data: UserProfile, docId?: string) => {
      const normalizedData: UserProfile = {
        ...data,
        uid: data.uid || docId || currentUid || '',
        balance: Number(data.balance ?? 0),
      };
      setUserProfile(prev => {
        if (
          !prev ||
          Number(prev.balance ?? 0) !== Number(normalizedData.balance ?? 0) ||
          prev.isPremium !== normalizedData.isPremium ||
          prev.isBlocked !== normalizedData.isBlocked ||
          prev.isVerified !== normalizedData.isVerified ||
          prev.isApproved !== normalizedData.isApproved ||
          prev.role !== normalizedData.role
        ) {
          return normalizedData;
        }
        return prev;
      });

      try {
        const demoSession = localStorage.getItem('demo_session');
        if (demoSession) {
          const session = JSON.parse(demoSession);
          localStorage.setItem('demo_session', JSON.stringify({ ...session, profile: normalizedData }));
        }
      } catch (_) {}
    };

    let fallbackUnsub: (() => void) | null = null;
    let primaryUnsub: (() => void) | null = null;

    const attachFallbackListener = () => {
      if (fallbackUnsub || !currentEmail) return;
      const qFallback = query(collection(db, 'users'), where('email', '==', currentEmail), limit(1));
      fallbackUnsub = onSnapshot(qFallback, (snap) => {
        if (!snap.empty) {
          const docSnap = snap.docs[0];
          applyLatestProfile(docSnap.data() as UserProfile, docSnap.id);
        }
      }, (err) => {
        console.warn('Fallback profile listener error:', err);
      });
    };

    if (currentUid) {
      const userRef = doc(db, 'users', currentUid);
      primaryUnsub = onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
          applyLatestProfile(docSnap.data() as UserProfile, docSnap.id);
        } else {
          attachFallbackListener();
        }
      }, (error: any) => {
        const isQuota = error?.code === 'resource-exhausted' || String(error?.message || '').toLowerCase().includes('quota');
        if (isQuota) {
          console.warn('Profile listener quota notice (using cached session):', error?.message || error);
          return;
        }
        console.warn('Profile listener error:', error);
        attachFallbackListener();
      });
    } else {
      attachFallbackListener();
    }

    return () => {
      if (primaryUnsub) primaryUnsub();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, [user?.uid, userProfile?.uid, userProfile?.email]);

  useEffect(() => {
    const bootstrapAdmin = async () => {
      // Check localStorage to avoid re-bootstrapping
      if (localStorage.getItem('admin_bootstrapped') === 'true') {
        initializationRef.current.admin = true;
        return;
      }
      
      try {
        const adminEmail = 'secure.node.admin@gmail.com';
        
        initializationRef.current.admin = true;
        localStorage.setItem('admin_bootstrapped', 'true');
        const q = query(collection(db, 'users'), where('email', '==', adminEmail), limit(1));
        const snapshot = await getDocs(q);
        
        if (snapshot.empty) {
          console.log('Bootstrapping admin user...');
          const adminId = 'admin-user-id';
          const adminProfile: UserProfile = {
            uid: adminId,
            userId: '100001',
            email: adminEmail,
            password: 'X9k@Secure2004',
            displayName: 'Super Admin',
            photoURL: 'https://ui-avatars.com/api/?name=Admin&background=f97316&color=fff',
            role: 'admin',
            balance: 0,
            isPremium: true,
            createdAt: Timestamp.now()
          };
          await setDoc(doc(db, 'users', adminId), adminProfile);
          console.log('Admin user bootstrapped successfully.');
        }
      } catch (error: any) {
        const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
        if (isQuota) {
          console.warn('Admin bootstrap quota notice (proceeding):', error?.message || error);
        } else {
          console.warn('Admin bootstrap notice:', error?.message || error);
        }
      }
    };
    // Delay bootstrap slightly to allow auth to warm up
    const timer = setTimeout(() => {
      bootstrapAdmin();
      bootstrapTestUser();
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  const bootstrapTestUser = async () => {
    if (localStorage.getItem('test_user_bootstrapped') === 'true') {
      return;
    }
    try {
      const testEmail = 'user@gmail.com';
      localStorage.setItem('test_user_bootstrapped', 'true');
      const q = query(collection(db, 'users'), where('email', '==', testEmail), limit(1));
      const snapshot = await getDocs(q);
      
      if (snapshot.empty) {
        console.log('Bootstrapping test user...');
        const testUserId = 'test-user-id';
        const testUserProfile: UserProfile = {
          uid: testUserId,
          userId: '100002',
          email: testEmail,
          password: 'password123',
          whatsapp: '01711223344',
          displayName: 'Test User',
          photoURL: 'https://ui-avatars.com/api/?name=Test+User&background=6366f1&color=fff',
          role: 'user',
          balance: 5000,
          isPremium: true,
          isApproved: true,
          isVerified: true,
          createdAt: Timestamp.now()
        };
        await setDoc(doc(db, 'users', testUserId), testUserProfile);
        console.log('Test user bootstrapped successfully.');
      }
    } catch (error: any) {
      console.warn('Test user bootstrap notice:', error?.message || error);
    }
  };

  useEffect(() => {
    const initializeProducts = async () => {
      // For admins, we allow re-running if not synced yet to ensure DB updates
      if (initializationRef.current.products && (userProfile?.role !== 'admin' || initializationRef.current.synced)) return;

      const cachedProductsRaw = localStorage.getItem('cached_portal_products');
      const cachedProductsTs = Number(localStorage.getItem('cached_portal_products_ts') || '0');
      const isProductsCacheFresh = Boolean(cachedProductsRaw && Date.now() - cachedProductsTs < 180000);
      const isAdminSyncedCached = localStorage.getItem('products_admin_synced') === 'true';

      if (isProductsCacheFresh && (userProfile?.role !== 'admin' || isAdminSyncedCached)) {
        initializationRef.current.products = true;
        if (userProfile?.role === 'admin') {
          initializationRef.current.synced = true;
        }
        return;
      }
      
      const getAdminProductOverrides = (): Record<number, Partial<Product>> => {
        try {
          const raw = localStorage.getItem('admin_product_overrides');
          return raw ? JSON.parse(raw) : {};
        } catch {
          return {};
        }
      };

      const applyProductOverrides = (baseList: Product[]): Product[] => {
        const overrides = getAdminProductOverrides();
        return baseList.map(p => {
          const ov = overrides[p.id];
          return ov ? { ...p, ...ov } : p;
        });
      };

      const mergeWithInitialProducts = (list: Product[]) => {
        const firestoreMap = new Map(list.map(p => [Number(p.id), p]));
        // Merge so Firestore updates override initial defaults
        const merged = initialProducts.map(ip => {
          const remote = firestoreMap.get(Number(ip.id));
          if (remote) {
            return { ...ip, ...remote };
          }
          return ip;
        });
        return applyProductOverrides(merged);
      };

      // Initialize with overrides immediately
      if (!products || products.length === 0) {
        setProducts(applyProductOverrides(initialProducts));
      }

      try {
        const q = query(collection(db, 'products'), limit(100));
        const snapshot = await getDocs(q);
        const productsData: Product[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data() as Product;
          productsData.push({ ...data, id: Number(doc.id) || data.id });
        });
        
        if (productsData.length > 0) {
          const mergedProducts = mergeWithInitialProducts(productsData);
          setProducts(mergedProducts);
          try {
            const serializable = mergedProducts.map(({ icon, ...rest }) => rest);
            localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
            localStorage.setItem('cached_portal_products_ts', String(Date.now()));
          } catch (_) {}
          initializationRef.current.products = true;
        } else {
          // Fallback to initial products if DB is empty
          const fallback = applyProductOverrides(initialProducts);
          setProducts(fallback);
          try {
            const serializable = fallback.map(({ icon, ...rest }) => rest);
            localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
            localStorage.setItem('cached_portal_products_ts', String(Date.now()));
          } catch (_) {}
          initializationRef.current.products = true;
        }

        if (userProfile?.role === 'admin' && !initializationRef.current.synced) {
          const missingProducts = initialProducts.filter(ip => !productsData.some(p => Number(p.id) === Number(ip.id)));
          if (missingProducts.length > 0) {
            console.log('Syncing missing products to Firestore:', missingProducts.length);
            const batch = writeBatch(db);
            missingProducts.forEach(p => {
              const ref = doc(db, 'products', p.id.toString());
              const { icon, ...productToSave } = p;
              batch.set(ref, productToSave);
            });
            await batch.commit();
            
            // Re-fetch to get current state
            const updatedSnapshot = await getDocs(q);
            const updatedProducts: Product[] = [];
            updatedSnapshot.forEach((doc) => {
              const data = doc.data() as Product;
              updatedProducts.push({ ...data, id: Number(doc.id) || data.id });
            });
            const merged = mergeWithInitialProducts(updatedProducts);
            setProducts(merged);
            try {
              const serializable = merged.map(({ icon, ...rest }) => rest);
              localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
              localStorage.setItem('cached_portal_products_ts', String(Date.now()));
            } catch (_) {}
          }
          try {
            localStorage.setItem('products_admin_synced', 'true');
          } catch (_) {}
          initializationRef.current.synced = true;
          initializationRef.current.products = true;
        }
      } catch (error: any) {
        const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
        if (isQuota) {
          console.warn('Firestore daily read quota limit reached. Using overrides/initial products.');
        } else {
          console.warn('Products initialization notice (using defaults):', error?.message || error);
        }

        if (!initializationRef.current.products) {
          const fallback = applyProductOverrides(initialProducts);
          setProducts(fallback);
          initializationRef.current.products = true;
        }
      }
    };
    
    if (!loading) {
      initializeProducts();
    }
  }, [loading, userProfile?.role]);

  // Removed the second useEffect that was redundant with initializeProducts

  // Optimized Admin Data Fetching to save quota
  const fetchAdminData = async (forceRefresh = false) => {
    if (loading || (userProfile?.role !== 'admin' && userProfile?.role !== 'sub-admin') || isAdminViewingUserPanel) return;

    const cachedAdminTs = Number(localStorage.getItem('cached_admin_data_ts') || '0');
    const isFreshAdminCache = !forceRefresh && orders.length > 0 && allUsers.length > 0 && (Date.now() - cachedAdminTs < 120000);
    if (isFreshAdminCache) {
      return;
    }

    console.log('Fetching admin dashboard data manually to save Firestore quota...');
    try {
      // 1. Fetch Orders
      const qOrders = query(
        collection(db, 'orders'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const ordersSnap = await getDocs(qOrders);
      const ordersData = ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Order));
      setOrders(ordersData);
      try {
        localStorage.setItem('cached_admin_orders', JSON.stringify(ordersData));
      } catch (_) {}

      // 2. Fetch Trash
      const qTrash = query(collection(db, 'trash'), orderBy('deletedAt', 'desc'), limit(50));
      const trashSnap = await getDocs(qTrash);
      const trashData = trashSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TrashItem));
      setTrashItems(trashData);
      try {
        localStorage.setItem('cached_admin_trash', JSON.stringify(trashData));
      } catch (_) {}

      // 3. Fetch Users
      const qUsers = query(
        collection(db, 'users'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const usersSnap = await getDocs(qUsers);
      const usersData = usersSnap.docs.map(d => {
        const raw = d.data() as UserProfile;
        return {
          ...raw,
          uid: raw.uid || d.id,
          balance: Number(raw.balance ?? 0),
        } as UserProfile;
      });
      setAllUsers(usersData);
      try {
        localStorage.setItem('cached_admin_users', JSON.stringify(usersData));
        localStorage.setItem('cached_admin_data_ts', String(Date.now()));
      } catch (_) {}
      
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
      if (isQuota) {
        console.warn('Admin view: Firestore quota exceeded. Displaying cached session data.');
        try {
          const cachedOrders = localStorage.getItem('cached_admin_orders');
          if (cachedOrders && orders.length === 0) {
            setOrders(JSON.parse(cachedOrders));
          }
          const cachedUsers = localStorage.getItem('cached_admin_users');
          if (cachedUsers && allUsers.length === 0) {
            setAllUsers(JSON.parse(cachedUsers));
          }
        } catch (_) {}
      } else {
        console.error('Error fetching admin data:', error);
      }
    }
  };

  useEffect(() => {
    // Fetch admin data automatically if empty or cache is older than 2 minutes
    if (!loading && (userProfile?.role === 'admin' || userProfile?.role === 'sub-admin') && !isAdminViewingUserPanel) {
      const cachedAdminTs = Number(localStorage.getItem('cached_admin_data_ts') || '0');
      if (orders.length === 0 || allUsers.length === 0 || Date.now() - cachedAdminTs >= 120000) {
        fetchAdminData(false);
      }
    }
  }, [userProfile?.role, loading, isAdminViewingUserPanel]);

  const updateProduct = async (id: number, updates: Partial<Product>) => {
    try {
      console.log("updateProduct called with id:", id, "updates:", updates);
      
      // 1. Immediately save into admin_product_overrides in localStorage
      try {
        const raw = localStorage.getItem('admin_product_overrides');
        const overrides = raw ? JSON.parse(raw) : {};
        overrides[id] = { ...(overrides[id] || {}), ...updates };
        localStorage.setItem('admin_product_overrides', JSON.stringify(overrides));
      } catch (_) {}

      // 2. Immediately update React state and cached products
      setProducts(prevProducts => {
        const nextProducts = prevProducts.map(p => Number(p.id) === Number(id) ? { ...p, ...updates } : p);
        try {
          const serializable = nextProducts.map(({ icon, ...rest }) => rest);
          localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
          localStorage.setItem('cached_portal_products_ts', String(Date.now()));
        } catch (_) {}
        return nextProducts;
      });
      
      setShowSuccess(true);

      // 3. Sync to Firestore with quota resilience
      try {
        const productRef = doc(db, 'products', id.toString());
        const { icon, ...serializableUpdates } = updates;
        const cleanUpdates: any = {};
        Object.entries(serializableUpdates).forEach(([key, value]) => {
          if (value === undefined) {
            cleanUpdates[key] = null;
          } else {
            cleanUpdates[key] = value !== null ? JSON.parse(JSON.stringify(value)) : null;
          }
        });

        const existingProd = products.find(p => Number(p.id) === Number(id));
        const baseFields: any = existingProd
          ? (() => {
              const { icon: _baseIcon, ...rest } = existingProd;
              return JSON.parse(JSON.stringify(rest));
            })()
          : { id };
        await setDoc(productRef, { ...baseFields, ...cleanUpdates }, { merge: true });
      } catch (dbError: any) {
        console.warn('Firestore updateProduct sync notice (using local overrides):', dbError?.message || dbError);
      }
    } catch (error) {
      console.error("updateProduct error:", error);
    }
  };

  const addProduct = async (productData: Omit<Product, 'id'>) => {
    try {
      // Find the highest ID to increment
      const maxId = products.length > 0 ? Math.max(...products.map(p => p.id)) : 0;
      const newId = maxId + 1;
      
      const productRef = doc(db, 'products', newId.toString());
      // Filter out non-serializable fields like 'icon'
      const { icon, ...serializableProduct } = productData as any;
      
      const cleanProduct: any = {};
      Object.entries(serializableProduct).forEach(([key, value]) => {
        if (value === undefined) {
          cleanProduct[key] = null;
        } else {
          cleanProduct[key] = value !== null ? JSON.parse(JSON.stringify(value)) : null;
        }
      });
      
      const newProductDoc = {
        ...cleanProduct,
        id: newId,
        isActive: true,
        createdAt: serverTimestamp()
      };
      
      await setDoc(productRef, newProductDoc);
      
      // Update local state instantly
      setProducts(prevProducts => {
        const nextProducts = [...prevProducts, {
          ...(productData as Product),
          id: newId,
          isActive: true
        }];
        try {
          const serializable = nextProducts.map(({ icon, ...rest }) => rest);
          localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
          localStorage.setItem('cached_portal_products_ts', String(Date.now()));
        } catch (_) {}
        return nextProducts;
      });
      
      setShowSuccess(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'products');
    }
  };

  const bulkUpdateToGlobalMarkup = async () => {
    try {
      setLoading(true);
      const batch = writeBatch(db);
      
      const mType = globalSettings?.markupType;
      const mValue = globalSettings?.markupValue;
      const isApiActive = globalSettings?.isApiResellingActive;

      products.forEach((product) => {
        const productRef = doc(db, 'products', product.id.toString());
        
        let newPrice = product.price;
        if (isApiActive && mValue) {
          if (mType === 'percentage') {
            newPrice = Math.ceil(product.price + (product.price * (mValue / 100)));
          } else {
            newPrice = product.price + mValue;
          }
        }

        // Also update options if any
        const newOptions = (product.options || []).map(opt => {
          let optPrice = opt.price;
          if (isApiActive && mValue) {
            if (mType === 'percentage') {
              optPrice = Math.ceil(opt.price + (opt.price * (mValue / 100)));
            } else {
              optPrice = opt.price + mValue;
            }
          }
          return { ...opt, price: optPrice };
        });

        batch.update(productRef, {
          price: newPrice,
          options: newOptions,
          markupType: null, // Clear individual markup to signify it's using global logic (now baked in)
          markupValue: null
        });
      });
      
      await batch.commit();
      setShowSuccess(true);
      setSuccessMessage({ 
        title: 'Bulk Update Successful', 
        message: `All ${products.length} services have been updated to fixed prices including markup.` 
      });
    } catch (error) {
      console.error('Error in bulk update:', error);
      alert('Failed to update services.');
    } finally {
      setLoading(false);
    }
  };

  const deleteProduct = async (id: number) => {
    try {
      const productRef = doc(db, 'products', id.toString());
      await deleteDoc(productRef);
      setProducts(prevProducts => {
        const nextProducts = prevProducts.filter(p => Number(p.id) !== Number(id));
        try {
          const serializable = nextProducts.map(({ icon, ...rest }) => rest);
          localStorage.setItem('cached_portal_products', JSON.stringify(serializable));
          localStorage.setItem('cached_portal_products_ts', String(Date.now()));
        } catch (_) {}
        return nextProducts;
      });
      setShowSuccess(true);
    } catch (error) {
      console.error('Error deleting product:', error);
      alert('Error deleting product: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const [allUsers, setAllUsers] = useState<UserProfile[]>(() => {
    try {
      const cached = localStorage.getItem('cached_admin_users');
      if (cached) return JSON.parse(cached);
    } catch (_) {}
    return [];
  });

  const updateOrderStatus = async (orderId: string, status: Order['status'], note: string, resultFile?: string, successLink?: string, oneTimeDownload?: boolean) => {
    try {
      const orderRef = doc(db, 'orders', orderId);

      // Check local orders state first to save Firestore daily read quota
      let orderData = orders.find(o => o.id === orderId);
      if (!orderData) {
        try {
          const orderSnap = await getDoc(orderRef);
          if (orderSnap.exists()) {
            orderData = { id: orderSnap.id, ...orderSnap.data() } as Order;
          }
        } catch (readErr: any) {
          const isQuota = readErr?.code === 'resource-exhausted' || readErr?.message?.toLowerCase()?.includes('quota');
          if (isQuota) {
            console.warn('Firestore read quota exceeded; using fallback order information.');
          } else {
            console.warn('Could not read order from Firestore:', readErr?.message);
          }
        }
      }

      const updates: any = { status, note, updatedAt: serverTimestamp() };
      if (status === 'completed') {
        updates.completedAt = serverTimestamp();
        updates.approvedAt = serverTimestamp();
      }
      if (resultFile) updates.resultFile = resultFile;
      if (successLink) updates.successLink = successLink;
      if (oneTimeDownload !== undefined) {
        updates.oneTimeDownload = oneTimeDownload;
        if (oneTimeDownload) {
          updates.downloadCount = 0;
          updates.isDownloadExpired = false;
        }
      }

      // Try updating in Firestore
      try {
        await updateDoc(orderRef, updates);
      } catch (writeErr: any) {
        const isQuota = writeErr?.code === 'resource-exhausted' || writeErr?.message?.toLowerCase()?.includes('quota');
        if (isQuota) {
          console.warn('Firestore quota exceeded during order status update. Saved to session cache.');
        } else {
          throw writeErr;
        }
      }

      const now = new Date();
      // Immediately update local state & cached orders
      setOrders(prevOrders => {
        const next = prevOrders.map(o => {
          if (o.id === orderId) {
            return {
              ...o,
              ...updates,
              completedAt: status === "completed" ? (o.completedAt || now) : o.completedAt,
              approvedAt: status === "completed" ? (o.approvedAt || now) : o.approvedAt,
              updatedAt: now
            };
          }
          return o;
        });
        try {
          localStorage.setItem('cached_admin_orders', JSON.stringify(next));
        } catch (_) {}
        return next;
      });

      // Handle balance refund/deduction based on status change
      if (orderData?.uid) {
        const userUid = orderData.uid;
        const targetUser = allUsers.find(u => u.uid === userUid);
        if (status === 'rejected' && orderData.status !== 'rejected') {
          // Refund the user
          const refundAmount = (orderData.price && orderData.price > 0) ? orderData.price : 0;
          if (refundAmount > 0) {
            const newBal = (targetUser?.balance || 0) + refundAmount;
            setAllUsers(prev => prev.map(u => u.uid === userUid ? { ...u, balance: newBal } : u));
            try {
              const userRef = doc(db, 'users', userUid);
              await updateDoc(userRef, { balance: newBal });
            } catch (uErr: any) {
              console.warn('Balance refund remote sync notice:', uErr?.message);
            }
          }
        } else if (status !== 'rejected' && orderData.status === 'rejected') {
          // Deduct the balance again if un-rejected
          const deductAmount = (orderData.price && orderData.price > 0) ? orderData.price : 0;
          if (deductAmount > 0) {
            const newBal = (targetUser?.balance || 0) - deductAmount;
            setAllUsers(prev => prev.map(u => u.uid === userUid ? { ...u, balance: newBal } : u));
            try {
              const userRef = doc(db, 'users', userUid);
              await updateDoc(userRef, { balance: newBal });
            } catch (uErr: any) {
              console.warn('Balance deduct remote sync notice:', uErr?.message);
            }
          }
        }
      }

      setShowSuccess(true);
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
      if (isQuota) {
        console.warn('Firestore quota limit reached. Order status updated in local session.');
        setShowSuccess(true);
        return;
      }
      console.error('Error updating order status:', error);
      if (error instanceof Error && error.message.includes('exceeds the maximum allowed size')) {
        alert('Error: The result file is too large to be saved. Please upload a smaller file (under 750KB).');
      } else {
        alert('Error updating order status: ' + (error instanceof Error ? error.message : String(error)));
      }
    }
  };

  const deleteOrder = async (orderId: string) => {
    try {
      const orderRef = doc(db, 'orders', orderId);
      let orderData = orders.find(o => o.id === orderId);
      if (!orderData) {
        try {
          const orderSnap = await getDoc(orderRef);
          if (orderSnap.exists()) {
            orderData = orderSnap.data() as Order;
          }
        } catch (_) {}
      }

      if (orderData) {
        const trashRef = doc(db, 'trash', orderId);
        try {
          await setDoc(trashRef, {
            id: orderId,
            type: 'order',
            data: orderData,
            deletedAt: Timestamp.now()
          });
          await deleteDoc(orderRef);
        } catch (tErr: any) {
          console.warn('Trash remote sync skipped due to quota/network:', tErr?.message);
        }
        setOrders(prev => {
          const next = prev.filter(o => o.id !== orderId);
          try {
            localStorage.setItem('cached_admin_orders', JSON.stringify(next));
          } catch (_) {}
          return next;
        });
        setShowSuccess(true);
      }
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
      if (isQuota) {
        console.warn('Firestore quota exceeded during order delete. Removed locally.');
        setOrders(prev => prev.filter(o => o.id !== orderId));
        setShowSuccess(true);
        return;
      }
      console.error('Error deleting order:', error);
      alert('Error deleting order: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const deleteUser = async (userId: string) => {
    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userRef);
      
      if (userSnap.exists()) {
        const userData = userSnap.data() as UserProfile;
        
        // Fetch orders for this user with limit
        const ordersQ = query(collection(db, 'orders'), where('uid', '==', userId), limit(100));
        const ordersSnap = await getDocs(ordersQ);
        const userOrders = ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        // Move to trash
        const trashRef = doc(db, 'trash', userId);
        await setDoc(trashRef, {
          id: userId,
          type: 'user',
          data: { ...userData, orders: userOrders }, // Include orders here
          deletedAt: Timestamp.now()
        });

        // Delete orders
        for (const order of ordersSnap.docs) {
          await deleteDoc(order.ref);
        }

        await deleteDoc(userRef);
        setShowSuccess(true);
      }
    } catch (error) {
      console.error('Error deleting user:', error);
      alert('Error deleting user: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const restoreItem = async (item: TrashItem) => {
    try {
      const collectionName = item.type === 'user' ? 'users' : item.type === 'order' ? 'orders' : 'products';
      const itemRef = doc(db, collectionName, item.id);
      await setDoc(itemRef, item.data);
      await deleteDoc(doc(db, 'trash', item.id));
      setShowSuccess(true);
    } catch (error) {
      console.error('Error restoring item:', error);
      alert('Error restoring item: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const permanentDeleteItem = async (item: TrashItem) => {
    try {
      // If it's an order and not rejected, we should probably refund now?
      // Or just delete permanently.
      if (item.type === 'order') {
        const orderData = item.data as Order;
        if (orderData.status !== 'rejected') {
          const userRef = doc(db, 'users', orderData.uid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            const userData = userSnap.data() as UserProfile;
            await updateDoc(userRef, {
              balance: (userData.balance || 0) + (orderData.price || 0)
            });
          }
        }
        await deleteDoc(doc(db, 'trash', item.id));
      } else if (item.type === 'user') {
        // Archive user instead of permanent delete
        const archiveRef = doc(db, 'archived_users', item.id);
        await setDoc(archiveRef, {
          ...item.data,
          archivedAt: Timestamp.now()
        });
        await deleteDoc(doc(db, 'trash', item.id));
      } else {
        await deleteDoc(doc(db, 'trash', item.id));
      }
      setShowSuccess(true);
    } catch (error) {
      console.error('Error permanently deleting item:', error);
      alert('Error permanently deleting item: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const updateUserProfile = async (displayName: string, photoURL: string, whatsapp: string, password?: string) => {
    if (!userProfile?.uid) return;
    try {
      const userRef = doc(db, 'users', userProfile.uid);
      const updates: any = {
        displayName,
        photoURL,
        whatsapp,
        uid: userProfile.uid,
        email: userProfile.email,
        role: userProfile.role,
        balance: userProfile.balance
      };
      if (password) updates.password = password;
      
      // Remove undefined values
      Object.keys(updates).forEach(key => updates[key] === undefined && delete updates[key]);

      await setDoc(userRef, updates, { merge: true });
      setShowSuccess(true);
    } catch (error) {
      console.error('Error updating profile:', error);
    }
  };

  const updateUser = async (uid: string, updates: Partial<UserProfile>) => {
    try {
      const userRef = doc(db, 'users', uid);
      await updateDoc(userRef, updates);
      setAllUsers(prev => {
        const next = prev.map(u => u.uid === uid ? { ...u, ...updates } : u);
        try {
          localStorage.setItem('cached_admin_users', JSON.stringify(next));
        } catch (_) {}
        return next;
      });
      setShowSuccess(true);
    } catch (error) {
      console.error('Error updating user:', error);
      alert('Error updating user: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const updateUserBalance = async (uid: string, newBalance: number) => {
    const numericBalance = Number(newBalance);
    if (!Number.isFinite(numericBalance)) {
      console.warn('Invalid balance amount:', newBalance);
      return;
    }

    // Update local state and caches immediately so UI reflects balance even under read-quota limits
    setAllUsers(prev => {
      const next = prev.map(u => u.uid === uid ? { ...u, balance: numericBalance } : u);
      try {
        localStorage.setItem('cached_admin_users', JSON.stringify(next));
      } catch (_) {}
      return next;
    });

    if (userProfile?.uid === uid) {
      setUserProfile(prev => {
        const updated = prev ? { ...prev, balance: numericBalance } : prev;
        try {
          const demoSession = localStorage.getItem('demo_session');
          if (demoSession && updated) {
            const session = JSON.parse(demoSession);
            localStorage.setItem('demo_session', JSON.stringify({ ...session, profile: updated }));
          }
        } catch (_) {}
        return updated;
      });
    }

    try {
      // Direct merge write without consuming an extra getDoc read quota unit
      const targetRef = doc(db, 'users', uid);
      await setDoc(targetRef, { balance: numericBalance }, { merge: true });
      setShowSuccess(true);
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || String(error?.message || '').toLowerCase().includes('quota');
      if (isQuota) {
        console.warn('Firestore quota limit reached during balance update; saved locally:', error?.message || error);
        setShowSuccess(true);
        return;
      }
      console.warn('Error updating balance:', error);
    }
  };

  
  // Check for the new secure admin route
  const isAdminRoute = window.location.pathname === '/secure-node-portal-v1x9k' || window.location.pathname.startsWith('/secure-node-portal-v1x9k');

  useEffect(() => {
    if (showSuccess) {
      const timer = setTimeout(() => setShowSuccess(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [showSuccess]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!user || !userProfile || (userProfile.role === 'user' && userProfile.isApproved === false)) {
    return <Login 
      globalSettings={globalSettings}
      onLogin={(userData, profileData) => {
        if (profileData.role === 'user' && profileData.isApproved === false) {
          return;
        }
        setUser(userData);
        setUserProfile(profileData);
        localStorage.setItem('demo_session', JSON.stringify({ user: userData, profile: profileData }));
      }} 
    />;
  }

  // Only open AdminPanel if the profile explicitly has 'admin' or 'sub-admin' role and is not previewing the user panel
  if ((userProfile.role === 'admin' || userProfile.role === 'sub-admin') && !isAdminViewingUserPanel) {
    return (
      <AdminPanel 
        userProfile={userProfile}
        orders={orders}
        allUsers={allUsers}
        products={products}
        trashItems={trashItems}
        globalSettings={globalSettings}
        updateGlobalSettings={updateGlobalSettings}
        updateOrderStatus={updateOrderStatus}
        deleteOrder={deleteOrder}
        deleteUser={deleteUser}
        restoreItem={restoreItem}
        permanentDeleteItem={permanentDeleteItem}
        updateUserBalance={updateUserBalance}
        updateUser={updateUser}
        updateProduct={updateProduct}
        addProduct={addProduct}
        deleteProduct={deleteProduct}
        bulkUpdateToGlobalMarkup={bulkUpdateToGlobalMarkup}
        onSignOut={handleSignOut}
        isAdminViewingUserPanel={isAdminViewingUserPanel}
        setIsAdminViewingUserPanel={setIsAdminViewingUserPanel}
        updateAdminProfile={updateUserProfile}
        onRefreshData={() => fetchAdminData(true)}
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        isDarkMode={isDarkMode}
        toggleDarkMode={toggleDarkMode}
      />
    );
  }

  return (
    <div className="relative">
      {isAdminViewingUserPanel && (
        <button 
          onClick={() => setIsAdminViewingUserPanel(false)}
          className="fixed top-4 right-4 z-[100] bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold shadow-lg hover:bg-indigo-700 transition-all flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4" />
          Back to Admin
        </button>
      )}
      <UserPanel 
        userProfile={userProfile} 
        setUserProfile={setUserProfile}
        products={products} 
        globalSettings={globalSettings}
        onOrderPlaced={(order) => {
          // UserPanel handles its own success notification
        }} 
        onSignOut={handleSignOut}
        updateUserProfile={updateUserProfile}
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        isDarkMode={isDarkMode}
        toggleDarkMode={toggleDarkMode}
      />
    </div>
  );
}
