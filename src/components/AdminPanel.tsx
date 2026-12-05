import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  LayoutDashboard, 
  Users, 
  User,
  Package, 
  ShoppingBag, 
  Settings, 
  LogOut, 
  LogIn,
  Search, 
  Bell, 
  Menu, 
  X, 
  ArrowUpRight, 
  ArrowRightLeft,
  DollarSign, 
  Clock, 
  MoreVertical, 
  Zap, 
  CheckCircle, 
  XCircle, 
  Plus, 
  Copy,
  Calendar,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ChevronsUp,
  ChevronsDown,
  UserCheck, 
  ShieldCheck,
  Send,
  HeartHandshake,
  PhoneCall,
  FileUp,
  Download,
  Eye,
  EyeOff,
  Trash2,
  Crown,
  Lock,
  Upload,
  RotateCcw,
  Tag,
  Filter,
  Edit3,
  Edit2,
  LayoutGrid,
  Smartphone,
  CreditCard,
  FileText,
  MapPin,
  Globe,
  Fingerprint,
  Landmark,
  Briefcase,
  GraduationCap,
  Heart,
  ShoppingCart,
  Mail,
  MessageSquare,
  Megaphone,
  Info,
  HelpCircle,
  Phone,
  Server,
  Sun,
  Moon,
  ArrowLeft,
  ShieldAlert,
  Ban,
  AlertTriangle,
  Share2,
  FileSearch,
  TrendingUp,
  Volume2,
  Activity
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import axios from 'axios';
import { cn, compressImageAsBase64, downloadFile, getExtensionFromUrl, getExtensionFromMime } from '../lib/utils';
import { uploadFile } from '../lib/uploadHelper';
import { UserProfile, Order, Product, GlobalSettings, TrashItem, ProviderRateConfig, RateAlert } from '../types';
import {
  DEFAULT_PROVIDER_RATE_CONFIGS,
  getMergedProviderRateConfigs,
  getConfiguredEndpointSlugForService,
  isServiceApiEnabledInSettings,
  evaluateServiceRateRisk,
  playRateAlertSignalBeep,
  dispatchRateSignalNotifications,
  mergeRateAlerts
} from '../utils/rateGuard';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { db, doc, setDoc, deleteDoc, Timestamp, updateDoc, getDoc, collection, query, where, limit, onSnapshot, serverTimestamp, getDocs, auth, storage, ref, uploadBytesResumable, getDownloadURL } from '../firebase';
import ServiceControls from './ServiceControls';
import { Logo } from './Logo';
import { SubAdminPanel } from './SubAdminPanel';
import { MessageModal } from './MessageModal';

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

interface AdminPanelProps {
  userProfile: UserProfile;
  orders: Order[];
  allUsers: UserProfile[];
  products: Product[];
  trashItems: TrashItem[];
  globalSettings: GlobalSettings;
  updateGlobalSettings: (updates: Partial<GlobalSettings>) => Promise<void>;
  updateOrderStatus: (orderId: string, status: Order['status'], note: string, resultFile?: string, successLink?: string, oneTimeDownload?: boolean) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  restoreItem: (item: TrashItem) => Promise<void>;
  permanentDeleteItem: (item: TrashItem) => Promise<void>;
  updateUserBalance: (userId: string, newBalance: number) => Promise<void>;
  updateUser: (uid: string, updates: Partial<UserProfile>) => Promise<void>;
  updateProduct: (productId: number, updates: Partial<Product>) => Promise<void>;
  addProduct: (product: Omit<Product, 'id'>) => Promise<void>;
  deleteProduct: (productId: number) => Promise<void>;
  bulkUpdateToGlobalMarkup: () => Promise<void>;
  onSignOut: () => Promise<void>;
  isAdminViewingUserPanel: boolean;
  setIsAdminViewingUserPanel: (value: boolean) => void;
  updateAdminProfile: (displayName: string, photoURL: string, whatsapp: string, password?: string) => Promise<void>;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (value: boolean) => void;
  isDarkMode: boolean;
  toggleDarkMode: () => void;
  onRefreshData?: () => Promise<void>;
}

const icons = {
  LayoutGrid, Smartphone, CreditCard, FileText, ShieldCheck, 
  UserCheck, MapPin, Globe, Search, Zap, Clock, Tag, 
  Fingerprint, Landmark, Briefcase, GraduationCap, Heart, 
  ShoppingCart, Settings, Bell, Info, HelpCircle, Mail, Phone, FileSearch, Lock
};

const AdminPanel: React.FC<AdminPanelProps> = ({
  userProfile,
  orders,
  allUsers,
  products,
  trashItems,
  globalSettings,
  updateGlobalSettings,
  updateOrderStatus,
  deleteOrder,
  deleteUser,
  restoreItem,
  permanentDeleteItem,
  updateUserBalance,
  updateUser,
  updateProduct,
  addProduct,
  deleteProduct,
  bulkUpdateToGlobalMarkup,
  onSignOut,
  isAdminViewingUserPanel,
  setIsAdminViewingUserPanel,
  updateAdminProfile,
  isSidebarOpen,
  setIsSidebarOpen,
  isDarkMode,
  toggleDarkMode,
  onRefreshData
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [adminThemeMode, setAdminThemeMode] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('admin_cosmos_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const setAdminTheme = (mode: 'dark' | 'light') => {
    setAdminThemeMode(mode);
    try {
      localStorage.setItem('admin_cosmos_theme', mode);
    } catch (_) {}
  };
  const isCosmosDark = adminThemeMode === 'dark';
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [revenueRange, setRevenueRange] = useState<'7d' | '30d'>('7d');
  const [isCopiedUserUrl, setIsCopiedUserUrl] = useState(false);
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [messageUser, setMessageUser] = useState<UserProfile | null>(null);

  const handleCopyUserUrl = () => {
    try {
      const url = "https://all-services-roan.vercel.app/";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = url;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setIsCopiedUserUrl(true);
      setTimeout(() => setIsCopiedUserUrl(false), 2500);
    } catch (err) {
      console.error('Failed to copy URL:', err);
    }
  };

  const handleManualRefresh = async () => {
    if (onRefreshData && !isRefreshing) {
      setIsRefreshing(true);
      try {
        await onRefreshData();
      } catch (err) {
        console.error('Refresh failed:', err);
      } finally {
        setTimeout(() => setIsRefreshing(false), 500); // Small delay for visual feedback
      }
    }
  };

  const handleDownloadReport = (reportType: string) => {
    let csvContent = "data:text/csv;charset=utf-8,";
    let fileName = "report.csv";

    // Convert inputs to dates for filtering
    const start = reportStartDate ? new Date(reportStartDate) : null;
    const end = reportEndDate ? new Date(reportEndDate) : null;
    if (end) end.setHours(23, 59, 59, 999); // Include full end day

    const filterByDate = (date: any) => {
      if (!start && !end) return true;
      const d = date?.toDate?.();
      if (!d) return false;
      if (start && d < start) return false;
      if (end && d > end) return false;
      return true;
    };

    if (reportType === '1') {
      // Products Statement (Who ordered what)
      fileName = "products_statement.csv";
      csvContent += "Product Name,Category,Total Orders,Total Revenue\n";
      products.forEach(p => {
        const productOrders = orders.filter(o => o.serviceId === p.id && filterByDate(o.createdAt));
        const revenue = productOrders.reduce((sum, o) => sum + (o.status === 'completed' ? o.price : 0), 0);
        csvContent += `"${p.titleEn}","${p.category}",${productOrders.length},${revenue}\n`;
      });
    } else if (reportType === '2') {
      // Users Statement
      fileName = "users_statement.csv";
      csvContent += "Name,Email,Role,Balance,Joined At\n";
      allUsers.filter(u => filterByDate(u.createdAt)).forEach(u => {
        csvContent += `"${u.displayName}","${u.email}","${u.role}",${u.balance},"${u.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      });
    } else if (reportType === '3') {
      // Orders Statement
      fileName = "orders_statement.csv";
      csvContent += "Order ID,Service,User,Data,Price,Status,Date\n";
      orders.filter(o => filterByDate(o.createdAt)).forEach(o => {
        csvContent += `"${o.id}","${o.serviceTitle}","${o.userEmail}","${o.data || ''}",${o.price},"${o.status}","${o.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      });
    } else if (reportType === 'all_users') {
      fileName = "all_users_report.csv";
      csvContent += "Name,Email,Role,Balance,Phone,Password,Joined At\n";
      allUsers.forEach(u => {
        csvContent += `"${u.displayName || ''}","${u.email}","${u.role}",${u.balance},"${u.whatsapp || ''}","${u.password || ''}","${u.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      });
    } else {
      alert('Invalid report type.');
      return;
    }
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSendNotification = async (type: 'whatsapp' | 'email' | 'gmail' | 'server-email', target: UserProfile | 'all' | 'selected') => {
    if (!notificationMessage) {
      alert('Please enter a message.');
      return;
    }

    const message = encodeURIComponent(notificationMessage);
    const subject = encodeURIComponent(notificationSubject);

    let targetUsers: UserProfile[] = [];

    if (target === 'all') {
      targetUsers = allUsers;
    } else if (target === 'selected') {
      targetUsers = allUsers.filter(u => selectedUserIds.includes(u.uid));
      if (targetUsers.length === 0) {
        alert('No users selected.');
        return;
      }
    } else {
      targetUsers = [target];
    }

    if (type === 'whatsapp') {
      if (targetUsers.length > 1) {
        const confirmMsg = targetUsers.length > 20 
          ? `You have selected ${targetUsers.length} users. This will open ${targetUsers.length} new tabs. Your browser might block pop-ups. Proceed?` 
          : `Send WhatsApp message to ${targetUsers.length} users? (Will open multiple tabs)`;
        
        if (!confirm(confirmMsg)) return;

        targetUsers.forEach((user, index) => {
          if (user.whatsapp) {
            const cleanNumber = user.whatsapp.replace(/\D/g, '');
            const whatsappUrl = `https://wa.me/${cleanNumber}?text=${message}`;
            setTimeout(() => {
              window.open(whatsappUrl, '_blank');
            }, index * 800); // 800ms delay to avoid browser blocking
          }
        });
      } else {
        const user = targetUsers[0];
        if (!user.whatsapp) {
          alert('User does not have a WhatsApp number.');
          return;
        }
        const cleanNumber = user.whatsapp.replace(/\D/g, '');
        const whatsappUrl = `https://wa.me/${cleanNumber}?text=${message}`;
        window.open(whatsappUrl, '_blank');
      }
    } else if (type === 'gmail') {
      const emails = targetUsers.map(u => u.email).filter(Boolean).join(',');
      if (targetUsers.length > 1) {
        // Use BCC for multiple recipients to protect privacy and send "at once"
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${emails}&su=${subject}&body=${message}`;
        window.open(gmailUrl, '_blank');
      } else {
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${emails}&su=${subject}&body=${message}`;
        window.open(gmailUrl, '_blank');
      }
    } else if (type === 'server-email') {
      const confirmMsg = targetUsers.length > 1 
        ? `Send server-side email to ${targetUsers.length} users? (This uses the secure.node.admin@gmail.com account)` 
        : `Send server-side email to ${targetUsers[0].email}?`;
      
      if (!confirm(confirmMsg)) return;

      setIsProcessing(true);
      try {
        const emails = targetUsers.map(u => u.email).filter(Boolean);
        let successCount = 0;

        // For large lists, it's better to send in small batches or individually to avoid timeouts
        for (const email of emails) {
          const response = await axios.post('/api/send-email', {
            to: email,
            subject: notificationSubject,
            message: notificationMessage,
            isEmailNotifyActive: true
          });
          if (response.data.success) successCount++;
        }

        alert(`Successfully sent ${successCount} out of ${emails.length} emails via server.`);
        setNotificationModalOpen(null);
      } catch (error: any) {
        console.error('Failed to send server email:', error);
        alert('Failed to send email via server. Check console for details.');
      } finally {
        setIsProcessing(false);
      }
    } else {
      const emails = targetUsers.map(u => u.email).filter(Boolean).join(',');
      if (targetUsers.length > 1) {
        const mailtoUrl = `mailto:?bcc=${emails}&subject=${subject}&body=${message}`;
        window.open(mailtoUrl, '_blank');
      } else {
        const mailtoUrl = `mailto:${emails}?subject=${subject}&body=${message}`;
        window.open(mailtoUrl, '_blank');
      }
    }
    
    setNotificationModalOpen(null);
  };

  const handleDownloadUserReport = (user: UserProfile, type: 'recharge' | 'orders' | 'profile') => {
    let csvContent = "data:text/csv;charset=utf-8,";
    let fileName = `user_${user.uid}_${type}.csv`;

    if (type === 'recharge') {
      fileName = `${user.displayName}_recharge_history.csv`;
      csvContent += "Order ID,Service,Amount,Status,Date\n";
      const userOrders = orders.filter(o => o.userEmail === user.email && (o.serviceTitle?.toLowerCase().includes('recharge') || o.serviceTitle?.toLowerCase().includes('topup')));
      userOrders.forEach(o => {
        csvContent += `"${o.id}","${o.serviceTitle}",${o.price},"${o.status}","${o.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      });
    } else if (type === 'orders') {
      fileName = `${user.displayName}_service_orders.csv`;
      csvContent += "Order ID,Service,Data,Price,Status,Date\n";
      const userOrders = orders.filter(o => o.userEmail === user.email && !(o.serviceTitle?.toLowerCase().includes('recharge') || o.serviceTitle?.toLowerCase().includes('topup')));
      userOrders.forEach(o => {
        csvContent += `"${o.id}","${o.serviceTitle}","${o.data || ''}",${o.price},"${o.status}","${o.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      });
    } else if (type === 'profile') {
      fileName = `${user.displayName}_profile_info.csv`;
      csvContent += "Field,Value\n";
      csvContent += `UID,"${user.uid}"\n`;
      csvContent += `Name,"${user.displayName}"\n`;
      csvContent += `Email,"${user.email}"\n`;
      csvContent += `Role,"${user.role}"\n`;
      csvContent += `Balance,${user.balance}\n`;
      csvContent += `Joined At,"${user.createdAt?.toDate?.()?.toLocaleString() || ''}"\n`;
      csvContent += `Is Blocked,"${(user as any).isBlocked ? 'Yes' : 'No'}"\n`;
    }

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const [activeTab, setActiveTab] = useState('dashboard');
  const [showCompletedOrdersPicker, setShowCompletedOrdersPicker] = useState(false);
  const [serviceFilter, setServiceFilter] = useState('All');
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [showAdminSearchResults, setShowAdminSearchResults] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState({ title: '', message: '' });
  
  const [rechargeSearchQuery, setRechargeSearchQuery] = useState('');
  const [premiumSearchQuery, setPremiumSearchQuery] = useState('');
  const [userTypeFilter, setUserTypeFilter] = useState<'All' | 'Admin' | 'User'>('All');
  const [viewingUser, setViewingUser] = useState<any | null>(null);
  const [forwardOrder, setForwardOrder] = useState<Order | null>(null);
  const [confirmForward, setConfirmForward] = useState<Order | null>(null);
  
  // Confirmation states
  const [deleteConfirm, setDeleteConfirm] = useState<{ type: 'user' | 'order', id: string } | null>(null);
  const [rejectPrompt, setRejectPrompt] = useState<{ id: string, defaultNote: string } | null>(null);
  const [rejectionNote, setRejectionNote] = useState('');
  const [balancePrompt, setBalancePrompt] = useState<{ uid: string, currentBalance: number } | null>(null);
  const [newBalanceValue, setNewBalanceValue] = useState('');
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [isEditUserModalOpen, setIsEditUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [userReportModalOpen, setUserReportModalOpen] = useState<UserProfile | null>(null);
  const [reportUserSearchModalOpen, setReportUserSearchModalOpen] = useState(false);
  const [reportUserSearchQuery, setReportUserSearchQuery] = useState('');
  
  // Notification States
  const [notificationModalOpen, setNotificationModalOpen] = useState<UserProfile | 'all' | 'selected' | null>(null);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [notificationSubject, setNotificationSubject] = useState('Important Update from User Panel');
  const [notificationUserSearch, setNotificationUserSearch] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  
  // Service Management States
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<Product | null>(null);
  const [serviceSearchQuery, setServiceSearchQuery] = useState('');

  // Trash Search & View States
  const [trashSearchQuery, setTrashSearchQuery] = useState('');
  const [trashTypeFilter, setTrashTypeFilter] = useState<'all' | 'order' | 'user' | 'product'>('all');
  const [viewingTrashItem, setViewingTrashItem] = useState<TrashItem | null>(null);

  const filteredTrashItems = trashItems.filter(item => {
    if (trashTypeFilter !== 'all' && item.type !== trashTypeFilter) {
      return false;
    }
    if (!trashSearchQuery.trim()) return true;
    const q = trashSearchQuery.toLowerCase().trim();

    if (item.id?.toLowerCase().includes(q)) return true;
    if (item.type === 'order' && `a${item.id?.slice(0, 3)}`.toLowerCase().includes(q)) return true;

    const data = item.data || {};
    if (data.serviceTitle?.toLowerCase().includes(q)) return true;
    if (data.titleEn?.toLowerCase().includes(q)) return true;
    if (data.titleBn?.toLowerCase().includes(q)) return true;
    if (data.displayName?.toLowerCase().includes(q)) return true;
    if (data.email?.toLowerCase().includes(q)) return true;
    if (data.userEmail?.toLowerCase().includes(q)) return true;
    if (data.userId?.toLowerCase().includes(q)) return true;
    if (data.data?.toLowerCase().includes(q)) return true;
    if (data.successLink?.toLowerCase().includes(q)) return true;
    if (data.category?.toLowerCase().includes(q)) return true;
    if (data.status?.toLowerCase().includes(q)) return true;
    if (item.type?.toLowerCase().includes(q)) return true;

    return false;
  });
  
  const isAdminAccount = (u: UserProfile) =>
    u.role?.toLowerCase() === 'admin' ||
    u.email?.toLowerCase() === 'secure.node.admin@gmail.com';

  const filteredPremiumUsers = allUsers.filter(u => !isAdminAccount(u) && u.isPremium && (
    u.displayName?.toLowerCase().includes(premiumSearchQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(premiumSearchQuery.toLowerCase()) ||
    u.userId?.toLowerCase().includes(premiumSearchQuery.toLowerCase())
  ));

  const filteredRegularUsers = allUsers.filter(u => !isAdminAccount(u) && !u.isPremium && (
    u.displayName?.toLowerCase().includes(premiumSearchQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(premiumSearchQuery.toLowerCase()) ||
    u.userId?.toLowerCase().includes(premiumSearchQuery.toLowerCase())
  ));

  const [serviceCategoryFilter, setServiceCategoryFilter] = useState('All');

  const filteredUsers = allUsers.filter(u => {
    if (isAdminAccount(u)) return false;

    const matchesSearch = u.displayName?.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
      u.email?.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
      u.userId?.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
      u.whatsapp?.toLowerCase().includes(userSearchQuery.toLowerCase());
    
    if (userTypeFilter === 'Admin') {
      return matchesSearch && u.role?.toLowerCase() === 'sub-admin';
    }
    if (userTypeFilter === 'User') {
      return matchesSearch && u.role?.toLowerCase() === 'user';
    }
    return matchesSearch;
  }).sort((a, b) => {
    const roleOrder: { [key: string]: number } = { 'sub-admin': 1, 'user': 2 };
    return (roleOrder[(a.role || '').toLowerCase()] || 3) - (roleOrder[(b.role || '').toLowerCase()] || 3);
  });

  const filteredReportUsers = allUsers.filter(u =>
    !isAdminAccount(u) && (
      u.displayName?.toLowerCase().includes(reportUserSearchQuery.toLowerCase()) ||
      u.email?.toLowerCase().includes(reportUserSearchQuery.toLowerCase()) ||
      u.userId?.toLowerCase().includes(reportUserSearchQuery.toLowerCase()) ||
      u.whatsapp?.toLowerCase().includes(reportUserSearchQuery.toLowerCase())
    )
  );

  // User Approvals States
  const [approvalSearchQuery, setApprovalSearchQuery] = useState('');
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<'pending' | 'approved' | 'all'>('pending');
  const [newBlacklistInput, setNewBlacklistInput] = useState('');
  const [showBlacklistModal, setShowBlacklistModal] = useState(false);
  const approvalTableRef = useRef<HTMLDivElement>(null);
  const trashTableRef = useRef<HTMLDivElement>(null);
  const mainContentRef = useRef<HTMLDivElement>(null);

  // Safe Date & Time Formatter
  const formatDateTime = (val: any) => {
    if (!val) return null;
    let date: Date | null = null;
    try {
      if (typeof val?.toDate === 'function') {
        date = val.toDate();
      } else if (val instanceof Date && !isNaN(val.getTime())) {
        date = val;
      } else if (typeof val === 'number') {
        const d = new Date(val);
        if (!isNaN(d.getTime())) date = d;
      } else if (typeof val === 'string') {
        const d = new Date(val);
        if (!isNaN(d.getTime())) date = d;
      } else if (typeof val === 'object' && typeof val?.seconds === 'number') {
        date = new Date(val.seconds * 1000);
      } else if (typeof val === 'object' && typeof val?._seconds === 'number') {
        date = new Date(val._seconds * 1000);
      }
    } catch (_) {}
    if (!date || isNaN(date.getTime())) return null;
    const dateStr = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    return { dateStr, timeStr, full: `${dateStr} ${timeStr}`, rawDate: date };
  };

  const scrollApprovalTable = (direction: 'left' | 'right') => {
    if (approvalTableRef.current) {
      const delta = direction === 'right' ? 380 : -380;
      approvalTableRef.current.scrollBy({
        left: delta,
        behavior: 'smooth'
      });
    }
  };

  const scrollTrashTable = (direction: 'left' | 'right' | 'start' | 'end') => {
    if (!trashTableRef.current) return;
    if (direction === 'start') {
      trashTableRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (direction === 'end') {
      trashTableRef.current.scrollTo({ left: trashTableRef.current.scrollWidth, behavior: 'smooth' });
    } else {
      const delta = direction === 'right' ? 380 : -380;
      trashTableRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    }
  };

  const scrollActiveTable = (direction: 'left' | 'right') => {
    const delta = direction === 'right' ? 380 : -380;
    if (activeTab === 'trash' && trashTableRef.current) {
      trashTableRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    } else if (activeTab === 'user-approvals' && approvalTableRef.current) {
      approvalTableRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      if (trashTableRef.current) trashTableRef.current.scrollBy({ left: delta, behavior: 'smooth' });
      if (approvalTableRef.current) approvalTableRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    }
  };

  const scrollVertical = (direction: 'up' | 'down') => {
    const delta = direction === 'down' ? 450 : -450;
    
    // Always scroll window and document root (where the main page scrollbar is)
    try {
      window.scrollBy({ top: delta, behavior: 'smooth' });
    } catch (e) {}
    try {
      if (document.documentElement && typeof document.documentElement.scrollBy === 'function') {
        document.documentElement.scrollBy({ top: delta, behavior: 'smooth' });
      }
    } catch (e) {}
    try {
      if (document.body && typeof document.body.scrollBy === 'function') {
        document.body.scrollBy({ top: delta, behavior: 'smooth' });
      }
    } catch (e) {}

    // Also scroll mainContentRef in case it has overflow
    if (mainContentRef.current) {
      try {
        mainContentRef.current.scrollBy({
          top: delta,
          behavior: 'smooth'
        });
      } catch (e) {}
    }
  };

  const scrollToEdge = (edge: 'top' | 'bottom') => {
    const maxScroll = Math.max(
      document.documentElement?.scrollHeight || 0,
      document.body?.scrollHeight || 0,
      mainContentRef.current?.scrollHeight || 0,
      100000
    );
    const targetTop = edge === 'top' ? 0 : maxScroll;

    try {
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
    } catch (e) {}
    try {
      if (document.documentElement && typeof document.documentElement.scrollTo === 'function') {
        document.documentElement.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    } catch (e) {}
    try {
      if (document.body && typeof document.body.scrollTo === 'function') {
        document.body.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    } catch (e) {}
    if (mainContentRef.current) {
      try {
        mainContentRef.current.scrollTo({
          top: edge === 'top' ? 0 : mainContentRef.current.scrollHeight,
          behavior: 'smooth'
        });
      } catch (e) {}
    }
  };

  const pendingApprovalsCount = allUsers.filter(u => u.role === 'user' && u.isApproved !== true).length;

  const handleAddBlacklist = async (numberToAdd?: string) => {
    const num = (numberToAdd || newBlacklistInput || '').trim();
    if (!num) return;
    const cleanNum = num.replace(/\D/g, '');
    const currentList = premiumSettingsForm.blacklistedNumbers || [];
    if (currentList.includes(cleanNum) || currentList.includes(num)) {
      alert('এই নম্বরটি ইতিমধ্যে ব্লকলিস্টে রয়েছে।');
      return;
    }

    const updated = [...currentList, cleanNum || num];
    setPremiumSettingsForm(prev => ({ ...prev, blacklistedNumbers: updated }));
    setNewBlacklistInput('');

    try {
      await updateGlobalSettings({
        blacklistedNumbers: updated
      });
      setShowSuccess(true);
      setSuccessMessage({
        title: 'নম্বর ব্লকলিস্ট হয়েছে!',
        message: `${num} নম্বরটি সফলভাবে ব্লকলিস্টে যুক্ত করা হয়েছে। এই নম্বর দিয়ে আর রেজিস্ট্রেশন বা লগইন করা যাবে না।`
      });
    } catch (err) {
      console.error('Failed to blacklist number:', err);
    }
  };

  const handleRemoveBlacklist = async (numberToRemove: string) => {
    const updated = (premiumSettingsForm.blacklistedNumbers || []).filter(n => n !== numberToRemove);
    setPremiumSettingsForm(prev => ({ ...prev, blacklistedNumbers: updated }));

    try {
      await updateGlobalSettings({
        blacklistedNumbers: updated
      });
      setShowSuccess(true);
      setSuccessMessage({
        title: 'ব্লকলিস্ট থেকে সরানো হয়েছে',
        message: `${numberToRemove} নম্বরটি ব্লকলিস্ট থেকে মুক্ত করা হয়েছে।`
      });
    } catch (err) {
      console.error('Failed to remove blacklist:', err);
    }
  };

  const filteredApprovalUsers = allUsers.filter(u => {
    if (u.role !== 'user') return false;
    
    // Status filter
    if (approvalStatusFilter === 'pending' && u.isApproved === true) return false;
    if (approvalStatusFilter === 'approved' && u.isApproved !== true) return false;

    const q = approvalSearchQuery.toLowerCase().trim();
    if (!q) return true;

    return (
      (u.displayName || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.userId || '').toLowerCase().includes(q) ||
      (u.whatsapp || '').toLowerCase().includes(q)
    );
  });

  const handleApproveUser = async (targetUser: UserProfile) => {
    try {
      // 1. Update user to approved in Firestore & local state
      await updateUser(targetUser.uid, {
        isApproved: true,
        isVerified: true,
        approvedAt: new Date()
      });

      // 2. Prepare WhatsApp confirmation message to user's phone
      let rawPhone = (targetUser.whatsapp || '').trim().replace(/\D/g, '');
      if (rawPhone.length === 11 && rawPhone.startsWith('0')) {
        rawPhone = '88' + rawPhone;
      }

      const customNote = (globalSettings?.approvalCustomMessage || '').trim();
      const msg = `অভিনন্দন! আপনার অ্যাকাউন্ট কনফার্ম ও অ্যাপ্রুভ (Approved) করা হয়েছে।

ইউজার আইডি: ${targetUser.userId || 'N/A'}
ইমেইল: ${targetUser.email}
${targetUser.password ? `পাসওয়ার্ড: ${targetUser.password}\n` : ''}
এখন আপনি সরাসরি লগইন করতে পারবেন:
https://all-services-roan.vercel.app/${customNote ? `\n\n${customNote}` : ''}`;

      if (rawPhone) {
        const waUrl = `https://wa.me/${rawPhone}?text=${encodeURIComponent(msg)}`;
        try {
          window.open(waUrl, '_blank');
        } catch (e) {
          console.error('Popup blocked:', e);
        }
      }

      setShowSuccess(true);
      setSuccessMessage({
        title: 'Account Approved!',
        message: `${targetUser.displayName || targetUser.email} এর অ্যাকাউন্ট অ্যাপ্রুভ করা হয়েছে এবং ব্যবহারকারীর হোয়াটসঅ্যাপে কনফার্মেশন পাঠানো হয়েছে।`
      });
    } catch (err: any) {
      console.error('Error approving user:', err);
      alert('ব্যবহারকারী অনুমোদন করতে ব্যর্থ হয়েছে: ' + (err.message || String(err)));
    }
  };

  const handleBlockUser = async (uid: string, isBlocked: boolean) => {
    try {
      const userRef = doc(db, 'users', uid);
      await setDoc(userRef, { isBlocked: !isBlocked }, { merge: true });
      setShowSuccess(true);
    } catch (error) {
      console.error('Error blocking user:', error);
    }
  };

  const handleDeleteUser = async (uid: string) => {
    try {
      await deleteUser(uid);
      setShowSuccess(true);
      setSuccessMessage({ title: 'Success!', message: 'User moved to trash.' });
      setDeleteConfirm(null);
    } catch (error) {
      console.error('Error deleting user:', error);
      alert('Error deleting user: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  // Modal for completing order with file upload
  const [completingOrder, setCompletingOrder] = useState<Order | null>(null);
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const premiumProductIds = products.filter(p => p.category === 'PREMIUM').map(p => p.id);
  const isPremium = (order: Order) => premiumProductIds.includes(order.serviceId) || [101, 102, 103, 104, 105, 111, 112, 113, 114, 115, 116].includes(order.serviceId);

  const filteredOrders = orders.filter(o => 
    o.status !== 'rejected' &&
    o.status !== 'completed' &&
    !o.serviceTitle?.toLowerCase().includes('recharge') &&
    !isPremium(o) && (
      o.serviceTitle?.toLowerCase().includes(orderSearchQuery.toLowerCase()) ||
      o.userEmail?.toLowerCase().includes(orderSearchQuery.toLowerCase())
    )
  );

  const filteredCompletedOrders = orders.filter(o => 
    o.status === 'completed' &&
    !o.serviceTitle?.toLowerCase().includes('recharge') &&
    !isPremium(o) && (
      o.serviceTitle?.toLowerCase().includes(orderSearchQuery.toLowerCase()) ||
      o.userEmail?.toLowerCase().includes(orderSearchQuery.toLowerCase())
    )
  );

  const filteredRejectedOrders = orders.filter(o => 
    o.status === 'rejected' &&
    !o.serviceTitle?.toLowerCase().includes('recharge') && (
      o.serviceTitle?.toLowerCase().includes(orderSearchQuery.toLowerCase()) ||
      o.userEmail?.toLowerCase().includes(orderSearchQuery.toLowerCase())
    )
  );

  const filteredPremiumOrders = orders.filter(o =>
    isPremium(o) && (
      o.serviceTitle?.toLowerCase().includes(orderSearchQuery.toLowerCase()) ||
      o.userEmail?.toLowerCase().includes(orderSearchQuery.toLowerCase())
    )
  );

  const filteredRechargeRequests = orders.filter(o => 
    o.serviceTitle === 'Recharge Request' && (
      o.userEmail?.toLowerCase().includes(rechargeSearchQuery.toLowerCase()) ||
      o.trxID?.toLowerCase().includes(rechargeSearchQuery.toLowerCase()) ||
      o.senderNumber?.toLowerCase().includes(rechargeSearchQuery.toLowerCase())
    )
  );
  const [resultFile, setResultFile] = useState<string | null>(null);
  const [orderResultFileObj, setOrderResultFileObj] = useState<File | null>(null);
  const [orderResultUploadStatus, setOrderResultUploadStatus] = useState<string>('');
  const [adminNote, setAdminNote] = useState('Order completed successfully');
  const [successLinkInput, setSuccessLinkInput] = useState('');
  const [isOneTimeDownload, setIsOneTimeDownload] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleResetDownloadLimit = async (orderId: string) => {
    if (!window.confirm('আপনি কি এই অর্ডারের ডাউনলোড লিমিট পুনরায় চালু (আনলক) করতে চান? ইউজার আবার ১ বার ডাউনলোড করতে পারবে।')) return;
    try {
      const orderRef = doc(db, 'orders', orderId);
      await updateDoc(orderRef, {
        downloadCount: 0,
        isDownloadExpired: false,
        updatedAt: serverTimestamp()
      });
      alert('ডাউনলোড লিমিট সফলভাবে পুনরায় আনলক করা হয়েছে!');
    } catch (err: any) {
      console.error('Failed to reset download limit:', err);
      alert('Failed to reset download limit: ' + err.message);
    }
  };

  const handleDownloadTrashFile = (item: TrashItem) => {
    // Generate CSV content
    let csvContent = "Field,Value\n";
    const data = item.data;
    for (const key in data) {
      csvContent += `${key},${JSON.stringify(data[key])}\n`;
    }
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", url);
    downloadAnchorNode.setAttribute("download", `trash_${item.type}_${item.id}.csv`);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    URL.revokeObjectURL(url);
  };

  const [profileForm, setProfileForm] = useState({
    displayName: userProfile.displayName || '',
    photoURL: userProfile.photoURL || ''
  });

  const [showAutoNidApiKey, setShowAutoNidApiKey] = useState(true);
  const [showVoterListApiKey, setShowVoterListApiKey] = useState(false);
  const [showTinCertApiKey, setShowTinCertApiKey] = useState(false);
  const [showNidPassSetApiKey, setShowNidPassSetApiKey] = useState(false);
  const [showNidVerifyApiKey, setShowNidVerifyApiKey] = useState(false);
  const [showNidToTinApiKey, setShowNidToTinApiKey] = useState(false);
  const [showNagadPinResetApiKey, setShowNagadPinResetApiKey] = useState(false);
  const [showServerCopyApiKey, setShowServerCopyApiKey] = useState(false);
  const [showInfoVerifyApiKey, setShowInfoVerifyApiKey] = useState(false);
  const [premiumSettingsForm, setPremiumSettingsForm] = useState({
    premiumUnlockFee: globalSettings?.premiumUnlockFee || 500,
    isPremiumFeatureActive: globalSettings?.isPremiumFeatureActive ?? true,
    isServiceManagementActive: globalSettings?.isServiceManagementActive ?? true,
    isPremiumFreeForEveryone: globalSettings?.isPremiumFreeForEveryone ?? false,
    bkashNumber: globalSettings?.bkashNumber || '',
    nagadNumber: globalSettings?.nagadNumber || '',
    rocketNumber: globalSettings?.rocketNumber || '',
    minRechargeAmount: globalSettings?.minRechargeAmount ?? 200,
    whatsappGroupLink: globalSettings?.whatsappGroupLink || '',
    whatsappSupportNumber: globalSettings?.whatsappSupportNumber || '',
    smsGatewayToken: '',
    isSmsNotifyActive: globalSettings?.isSmsNotifyActive ?? true,
    adminPhoneNumber: (globalSettings?.adminPhoneNumber === '01811152997' ? '' : globalSettings?.adminPhoneNumber) || '',
    porichoyApiKey: globalSettings?.porichoyApiKey || '',
    enkimaaApiKey: globalSettings?.enkimaaApiKey || '',
    isAutoSignApiActive: globalSettings?.isAutoSignApiActive ?? false,
    autoSignApiKey: globalSettings?.autoSignApiKey || '',
    isInfoVerifyApiActive: globalSettings?.isInfoVerifyApiActive ?? false,
    infoVerifyApiKey: globalSettings?.infoVerifyApiKey || '',
    infoVerifyApiUrl: globalSettings?.infoVerifyApiUrl || '',
    isServerCopyApiActive: globalSettings?.isServerCopyApiActive ?? false,
    serverCopyApiKey: globalSettings?.serverCopyApiKey || '',
    serverCopyApiUrl: globalSettings?.serverCopyApiUrl || '',
    isAutoNidApiActive: globalSettings?.isAutoNidApiActive ?? false,
    autoNidApiKey: globalSettings?.autoNidApiKey || '',
    autoNidApiUrl: globalSettings?.autoNidApiUrl || '',
    isAutoSignMaintenance: globalSettings?.isAutoSignMaintenance ?? false,
    isInfoVerifyMaintenance: globalSettings?.isInfoVerifyMaintenance ?? false,
    isServerCopyMaintenance: globalSettings?.isServerCopyMaintenance ?? false,
    isAutoNidMaintenance: globalSettings?.isAutoNidMaintenance ?? false,
    isApiResellingActive: globalSettings?.isApiResellingActive ?? false,
    providerApiUrl: globalSettings?.providerApiUrl || '',
    providerApiKey: globalSettings?.providerApiKey || '',
    markupType: globalSettings?.markupType || 'flat',
    markupValue: globalSettings?.markupValue || 0,
    isSmartCardApiActive: globalSettings?.isSmartCardApiActive ?? false,
    isNicknameApiActive: globalSettings?.isNicknameApiActive ?? false,
    isVaccineCardApiActive: globalSettings?.isVaccineCardApiActive ?? false,
    isPscVectorApiActive: globalSettings?.isPscVectorApiActive ?? false,
    isAutoSignTokenBased: globalSettings?.isAutoSignTokenBased ?? false,
    autoSignTokenUrl: globalSettings?.autoSignTokenUrl || '',
    isInfoVerifyTokenBased: globalSettings?.isInfoVerifyTokenBased ?? false,
    infoVerifyTokenUrl: globalSettings?.infoVerifyTokenUrl || '',
    isServerCopyTokenBased: globalSettings?.isServerCopyTokenBased ?? false,
    serverCopyTokenUrl: globalSettings?.serverCopyTokenUrl || '',
    isAutoNidTokenBased: globalSettings?.isAutoNidTokenBased ?? false,
    autoNidTokenUrl: globalSettings?.autoNidTokenUrl || '',
    isSmartVoterApiActive: globalSettings?.isSmartVoterApiActive ?? false,
    smartVoterApiKey: globalSettings?.smartVoterApiKey || '',
    isSmartVoterTokenBased: globalSettings?.isSmartVoterTokenBased ?? false,
    smartVoterTokenUrl: globalSettings?.smartVoterTokenUrl || '',
    isVoterListApiActive: globalSettings?.isVoterListApiActive ?? false,
    voterListApiKey: globalSettings?.voterListApiKey || '',
    voterListApiUrl: globalSettings?.voterListApiUrl || '',
    isVoterListTokenBased: globalSettings?.isVoterListTokenBased ?? false,
    voterListTokenUrl: globalSettings?.voterListTokenUrl || '',
    isTinCertApiActive: globalSettings?.isTinCertApiActive ?? false,
    tinCertApiKey: globalSettings?.tinCertApiKey || '',
    tinCertApiUrl: globalSettings?.tinCertApiUrl || '',
    isTinCertTokenBased: globalSettings?.isTinCertTokenBased ?? false,
    tinCertTokenUrl: globalSettings?.tinCertTokenUrl || '',
    isNidPassSetApiActive: globalSettings?.isNidPassSetApiActive ?? false,
    nidPassSetApiKey: globalSettings?.nidPassSetApiKey || '',
    nidPassSetApiUrl: globalSettings?.nidPassSetApiUrl || '',
    isNidPassSetTokenBased: globalSettings?.isNidPassSetTokenBased ?? false,
    nidPassSetTokenUrl: globalSettings?.nidPassSetTokenUrl || '',
    isNidVerifyApiActive: globalSettings?.isNidVerifyApiActive ?? false,
    nidVerifyApiKey: globalSettings?.nidVerifyApiKey || '',
    nidVerifyApiUrl: globalSettings?.nidVerifyApiUrl || '',
    isNidVerifyTokenBased: globalSettings?.isNidVerifyTokenBased ?? false,
    nidVerifyTokenUrl: globalSettings?.nidVerifyTokenUrl || '',
    isNidVerifyMaintenance: globalSettings?.isNidVerifyMaintenance ?? false,
    isNidToTinApiActive: globalSettings?.isNidToTinApiActive ?? false,
    nidToTinApiKey: globalSettings?.nidToTinApiKey || '',
    nidToTinApiUrl: globalSettings?.nidToTinApiUrl || '',
    isNidToTinTokenBased: globalSettings?.isNidToTinTokenBased ?? false,
    nidToTinTokenUrl: globalSettings?.nidToTinTokenUrl || '',
    isNidToTinMaintenance: globalSettings?.isNidToTinMaintenance ?? false,
    isNagadPinResetApiActive: globalSettings?.isNagadPinResetApiActive ?? false,
    nagadPinResetApiKey: globalSettings?.nagadPinResetApiKey || '',
    nagadPinResetApiUrl: globalSettings?.nagadPinResetApiUrl || '',
    isNagadPinResetTokenBased: globalSettings?.isNagadPinResetTokenBased ?? false,
    nagadPinResetTokenUrl: globalSettings?.nagadPinResetTokenUrl || '',
    isNagadPinResetMaintenance: globalSettings?.isNagadPinResetMaintenance ?? false,
    telegramBotToken: globalSettings?.telegramBotToken || '',
    telegramChatId: globalSettings?.telegramChatId || '',
    whatsappNotifyNumber: globalSettings?.whatsappNotifyNumber || '',
    isTelegramNotifyActive: globalSettings?.isTelegramNotifyActive ?? false,
    isWhatsappNotifyActive: globalSettings?.isWhatsappNotifyActive ?? false,
    marqueeText: globalSettings?.marqueeText || 'যেকোনো অভিযোগ বা মূল্যবান পরামর্শ থাকলে আমাদের জানাতে ভুলবেন না। আপনাদের আস্থাই আমাদের মূল লক্ষ্য। ধন্যবাদ।',
    approvalCustomMessage: globalSettings?.approvalCustomMessage || '',
    categories: globalSettings?.categories || ['NID', 'Certificate', 'Biometric', 'Location', 'Passport', 'Server', 'Tax', 'Government', 'Social', 'Premium'],
    apkLink: globalSettings?.apkLink || '',
    siteName: globalSettings?.siteName || 'All Services',
    siteDescription: globalSettings?.siteDescription || 'PLATFORM',
    logoUrl: globalSettings?.logoUrl || '',
    blacklistedNumbers: globalSettings?.blacklistedNumbers || [],
    blockGovtSeries: globalSettings?.blockGovtSeries ?? true,
    isRateGuardActive: globalSettings?.isRateGuardActive ?? true,
    isAutoPauseOnLoss: globalSettings?.isAutoPauseOnLoss ?? false,
    isRateAlertAudioEnabled: globalSettings?.isRateAlertAudioEnabled ?? true,
    minProfitMargin: globalSettings?.minProfitMargin ?? 0,
    providerCatalogUrl: globalSettings?.providerCatalogUrl || 'https://apiprotal.com',
    providerRateConfigs: getMergedProviderRateConfigs(globalSettings),
    rateAlerts: globalSettings?.rateAlerts || [],
    lastRateCheckAt: globalSettings?.lastRateCheckAt || ''
  });

  const [isCheckingRates, setIsCheckingRates] = useState(false);
  const [rateCheckFeedback, setRateCheckFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [inlineSellingPrices, setInlineSellingPrices] = useState<Record<number, string>>({});
  const lastAudioAlertKeyRef = useRef<string>('');
  const autoCheckTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    setProfileForm({
      displayName: userProfile.displayName || '',
      photoURL: userProfile.photoURL || ''
    });
  }, [userProfile]);

  useEffect(() => {
    if (globalSettings) {
      setPremiumSettingsForm({
        premiumUnlockFee: globalSettings.premiumUnlockFee || 500,
        isPremiumFeatureActive: globalSettings.isPremiumFeatureActive ?? true,
        isServiceManagementActive: globalSettings.isServiceManagementActive ?? true,
        isPremiumFreeForEveryone: globalSettings.isPremiumFreeForEveryone ?? false,
        bkashNumber: globalSettings.bkashNumber || '',
        nagadNumber: globalSettings.nagadNumber || '',
        rocketNumber: globalSettings.rocketNumber || '',
        minRechargeAmount: globalSettings.minRechargeAmount ?? 200,
        whatsappGroupLink: globalSettings.whatsappGroupLink || '',
        whatsappSupportNumber: globalSettings.whatsappSupportNumber || '',
        smsGatewayToken: '',
        isSmsNotifyActive: globalSettings.isSmsNotifyActive ?? true,
        adminPhoneNumber: (globalSettings.adminPhoneNumber === '01811152997' ? '' : globalSettings.adminPhoneNumber) || '',
        porichoyApiKey: globalSettings.porichoyApiKey || '',
        enkimaaApiKey: globalSettings.enkimaaApiKey || '',
        isAutoSignApiActive: globalSettings.isAutoSignApiActive ?? false,
        autoSignApiKey: globalSettings.autoSignApiKey || '',
        isInfoVerifyApiActive: globalSettings.isInfoVerifyApiActive ?? false,
        infoVerifyApiKey: globalSettings.infoVerifyApiKey || '',
        infoVerifyApiUrl: globalSettings.infoVerifyApiUrl || '',
        isServerCopyApiActive: globalSettings.isServerCopyApiActive ?? false,
        serverCopyApiKey: globalSettings.serverCopyApiKey || '',
        serverCopyApiUrl: globalSettings.serverCopyApiUrl || '',
        isAutoNidApiActive: globalSettings.isAutoNidApiActive ?? false,
        autoNidApiKey: globalSettings.autoNidApiKey || '',
        autoNidApiUrl: globalSettings.autoNidApiUrl || '',
        isAutoSignMaintenance: globalSettings.isAutoSignMaintenance ?? false,
        isInfoVerifyMaintenance: globalSettings.isInfoVerifyMaintenance ?? false,
        isServerCopyMaintenance: globalSettings.isServerCopyMaintenance ?? false,
        isAutoNidMaintenance: globalSettings.isAutoNidMaintenance ?? false,
        isApiResellingActive: globalSettings.isApiResellingActive ?? false,
        providerApiUrl: globalSettings.providerApiUrl || '',
        providerApiKey: globalSettings.providerApiKey || '',
        markupType: globalSettings.markupType || 'flat',
        markupValue: globalSettings.markupValue || 0,
        isSmartCardApiActive: globalSettings.isSmartCardApiActive ?? false,
        isNicknameApiActive: globalSettings.isNicknameApiActive ?? false,
        isVaccineCardApiActive: globalSettings.isVaccineCardApiActive ?? false,
        isPscVectorApiActive: globalSettings.isPscVectorApiActive ?? false,
        isAutoSignTokenBased: globalSettings.isAutoSignTokenBased ?? false,
        autoSignTokenUrl: globalSettings.autoSignTokenUrl || '',
        isInfoVerifyTokenBased: globalSettings.isInfoVerifyTokenBased ?? false,
        infoVerifyTokenUrl: globalSettings.infoVerifyTokenUrl || '',
        isServerCopyTokenBased: globalSettings.isServerCopyTokenBased ?? false,
        serverCopyTokenUrl: globalSettings.serverCopyTokenUrl || '',
        isAutoNidTokenBased: globalSettings.isAutoNidTokenBased ?? false,
        autoNidTokenUrl: globalSettings.autoNidTokenUrl || '',
        isSmartVoterApiActive: globalSettings.isSmartVoterApiActive ?? false,
        smartVoterApiKey: globalSettings.smartVoterApiKey || '',
        isSmartVoterTokenBased: globalSettings.isSmartVoterTokenBased ?? false,
        smartVoterTokenUrl: globalSettings.smartVoterTokenUrl || '',
        isVoterListApiActive: globalSettings.isVoterListApiActive ?? false,
        voterListApiKey: globalSettings.voterListApiKey || '',
        voterListApiUrl: globalSettings.voterListApiUrl || '',
        isVoterListTokenBased: globalSettings.isVoterListTokenBased ?? false,
        voterListTokenUrl: globalSettings.voterListTokenUrl || '',
        isTinCertApiActive: globalSettings.isTinCertApiActive ?? false,
        tinCertApiKey: globalSettings.tinCertApiKey || '',
        tinCertApiUrl: globalSettings.tinCertApiUrl || '',
        isTinCertTokenBased: globalSettings.isTinCertTokenBased ?? false,
        tinCertTokenUrl: globalSettings.tinCertTokenUrl || '',
        isNidPassSetApiActive: globalSettings.isNidPassSetApiActive ?? false,
        nidPassSetApiKey: globalSettings.nidPassSetApiKey || '',
        nidPassSetApiUrl: globalSettings.nidPassSetApiUrl || '',
        isNidPassSetTokenBased: globalSettings.isNidPassSetTokenBased ?? false,
        nidPassSetTokenUrl: globalSettings.nidPassSetTokenUrl || '',
        isNidVerifyApiActive: globalSettings.isNidVerifyApiActive ?? false,
        nidVerifyApiKey: globalSettings.nidVerifyApiKey || '',
        nidVerifyApiUrl: globalSettings.nidVerifyApiUrl || '',
        isNidVerifyTokenBased: globalSettings.isNidVerifyTokenBased ?? false,
        nidVerifyTokenUrl: globalSettings.nidVerifyTokenUrl || '',
        isNidVerifyMaintenance: globalSettings.isNidVerifyMaintenance ?? false,
        isNidToTinApiActive: globalSettings.isNidToTinApiActive ?? false,
        nidToTinApiKey: globalSettings.nidToTinApiKey || '',
        nidToTinApiUrl: globalSettings.nidToTinApiUrl || '',
        isNidToTinTokenBased: globalSettings.isNidToTinTokenBased ?? false,
        nidToTinTokenUrl: globalSettings.nidToTinTokenUrl || '',
        isNidToTinMaintenance: globalSettings.isNidToTinMaintenance ?? false,
        isNagadPinResetApiActive: globalSettings.isNagadPinResetApiActive ?? false,
        nagadPinResetApiKey: globalSettings.nagadPinResetApiKey || '',
        nagadPinResetApiUrl: globalSettings.nagadPinResetApiUrl || '',
        isNagadPinResetTokenBased: globalSettings.isNagadPinResetTokenBased ?? false,
        nagadPinResetTokenUrl: globalSettings.nagadPinResetTokenUrl || '',
        isNagadPinResetMaintenance: globalSettings.isNagadPinResetMaintenance ?? false,
        telegramBotToken: globalSettings.telegramBotToken || '',
        telegramChatId: globalSettings.telegramChatId || '',
        whatsappNotifyNumber: globalSettings.whatsappNotifyNumber || '',
        isTelegramNotifyActive: globalSettings.isTelegramNotifyActive ?? false,
        isWhatsappNotifyActive: globalSettings.isWhatsappNotifyActive ?? false,
        categories: globalSettings.categories || ['NID', 'Certificate', 'Biometric', 'Location', 'Passport', 'Server', 'Tax', 'Government', 'Social', 'Premium'],
        apkLink: globalSettings.apkLink || '',
        approvalCustomMessage: globalSettings.approvalCustomMessage || '',
        siteName: globalSettings.siteName || 'All Services',
        siteDescription: globalSettings.siteDescription || 'PLATFORM',
        logoUrl: globalSettings.logoUrl || '',
        blacklistedNumbers: globalSettings.blacklistedNumbers || [],
        blockGovtSeries: globalSettings.blockGovtSeries ?? true,
        isRateGuardActive: globalSettings.isRateGuardActive ?? true,
        isAutoPauseOnLoss: globalSettings.isAutoPauseOnLoss ?? false,
        isRateAlertAudioEnabled: globalSettings.isRateAlertAudioEnabled ?? true,
        minProfitMargin: globalSettings.minProfitMargin ?? 0,
        providerCatalogUrl: globalSettings.providerCatalogUrl || 'https://apiprotal.com',
        providerRateConfigs: getMergedProviderRateConfigs(globalSettings),
        rateAlerts: globalSettings.rateAlerts || [],
        lastRateCheckAt: globalSettings.lastRateCheckAt || ''
      });
    }
  }, [globalSettings]);

  const activeRateConfigs = getMergedProviderRateConfigs(premiumSettingsForm as GlobalSettings);
  const minMarginSetting = Number(premiumSettingsForm.minProfitMargin ?? globalSettings?.minProfitMargin ?? 0);
  const unacknowledgedRateAlerts = (globalSettings?.rateAlerts || []).filter((a) => !a.acknowledged);

  const riskyServiceEvaluations = Object.values(activeRateConfigs)
    .map((cfg) => {
      const prod = products.find((p) => p.id === cfg.serviceId);
      const evalResult = evaluateServiceRateRisk(cfg, prod, minMarginSetting);
      const isApiOn = isServiceApiEnabledInSettings(cfg.serviceId, globalSettings);
      return { cfg, prod, evalResult, isApiOn };
    })
    .filter((item) => item.evalResult.status !== 'profitable' && (item.isApiOn || item.evalResult.status === 'rate_increased' || item.evalResult.status === 'loss_risk'));

  const totalRateSignals = unacknowledgedRateAlerts.length + riskyServiceEvaluations.length;

  useEffect(() => {
    if (totalRateSignals > 0 && (globalSettings?.isRateAlertAudioEnabled ?? true)) {
      const signalKey = `${unacknowledgedRateAlerts.map((a) => a.id).join(',')}|${riskyServiceEvaluations.map((r) => `${r.cfg.serviceId}:${r.evalResult.effectiveCost}`).join(',')}`;
      if (signalKey && lastAudioAlertKeyRef.current !== signalKey) {
        lastAudioAlertKeyRef.current = signalKey;
        playRateAlertSignalBeep();
      }
    }
  }, [totalRateSignals]);

  const runRateGuardCheck = async (manual = false) => {
    if (isCheckingRates) return;
    setIsCheckingRates(true);
    if (manual) setRateCheckFeedback(null);
    try {
      const catalogUrl = (premiumSettingsForm.providerCatalogUrl || globalSettings?.providerCatalogUrl || 'https://apiprotal.com').trim();
      const res = await axios.post('/api/service/rate-check', {
        providerCatalogUrl: catalogUrl,
        providerApiUrl: (premiumSettingsForm.providerApiUrl || globalSettings?.providerApiUrl || '').trim(),
        providerApiKey: (premiumSettingsForm.providerApiKey || globalSettings?.providerApiKey || '').trim()
      });

      if (!res.data?.success) {
        if (manual) setRateCheckFeedback({ type: 'err', text: res.data?.error || 'রেট চেক ব্যর্থ হয়েছে।' });
        return;
      }

      const ratesByPath: Record<string, number> = res.data.ratesByPath || {};
      const smmRatesById: Record<string, { name: string; rate: number }> = res.data.smmRatesById || {};
      const checkedAt = res.data.checkedAt || new Date().toISOString();

      const updatedConfigs: Record<string, ProviderRateConfig> = { ...activeRateConfigs };
      const existingAlerts: RateAlert[] = [...(globalSettings?.rateAlerts || [])];
      const newlyTriggeredAlerts: RateAlert[] = [];
      let matchedCount = 0;

      for (const [key, cfg] of Object.entries(updatedConfigs)) {
        const prod = products.find((p) => p.id === cfg.serviceId);
        const slug = getConfiguredEndpointSlugForService(cfg.serviceId, globalSettings, cfg.endpointSlug);
        let liveRate: number | undefined = undefined;

        if (slug && ratesByPath[slug] !== undefined) {
          liveRate = Number(ratesByPath[slug]);
        } else if (prod?.providerServiceId && smmRatesById[String(prod.providerServiceId)] !== undefined) {
          liveRate = Number(smmRatesById[String(prod.providerServiceId)].rate);
        }

        if (liveRate !== undefined && Number.isFinite(liveRate)) {
          matchedCount++;
          const prevKnown = Number(cfg.expectedCost ?? 0);
          const sellingPrice = Number(prod?.discountPrice && prod.discountPrice > 0 ? prod.discountPrice : prod?.price || 0);
          updatedConfigs[key] = {
            ...cfg,
            endpointSlug: slug || cfg.endpointSlug,
            lastSeenCost: liveRate,
            lastCheckedAt: checkedAt
          };

          const minMargin = Number(premiumSettingsForm.minProfitMargin ?? globalSettings?.minProfitMargin ?? 0);
          const isRateIncreased = liveRate > prevKnown;
          const isLossRisk = sellingPrice > 0 && liveRate >= sellingPrice;
          const isLowMargin = sellingPrice > 0 && (sellingPrice - liveRate) < minMargin;

          if (isRateIncreased || isLossRisk || isLowMargin) {
            const alertId = `rate_${cfg.serviceId}_${liveRate}`;
            const alreadyUnack = existingAlerts.some((a) => a.id === alertId && !a.acknowledged);
            let autoPaused = false;
            if ((premiumSettingsForm.isAutoPauseOnLoss || globalSettings?.isAutoPauseOnLoss) && isLossRisk && prod?.isActive) {
              try {
                await updateProduct(cfg.serviceId, { isActive: false });
                autoPaused = true;
              } catch {}
            }
            const reason: RateAlert['reason'] = isLossRisk
              ? 'loss_risk'
              : isRateIncreased
              ? 'rate_increased'
              : 'low_margin';
            const message = isLossRisk
              ? `${cfg.serviceLabel}: প্রোভাইডার রেট ৳${liveRate} হয়েছে যা বিক্রয় মূল্য ৳${sellingPrice}-এর সমান বা বেশি (লস ঝুঁকি!)${autoPaused ? ' — সার্ভিস অটো বন্ধ করা হয়েছে।' : ''}`
              : isRateIncreased
              ? `${cfg.serviceLabel}: প্রোভাইডার রেট ৳${prevKnown} থেকে বেড়ে ৳${liveRate} হয়েছে (বিক্রয় মূল্য ৳${sellingPrice})।`
              : `${cfg.serviceLabel}: নিট লাভ ৳${(sellingPrice - liveRate).toFixed(2)} (মার্জিন কম)।`;

            const newAlert: RateAlert = {
              id: alertId,
              serviceId: cfg.serviceId,
              serviceLabel: cfg.serviceLabel,
              endpointSlug: slug || cfg.endpointSlug,
              previousCost: prevKnown,
              newCost: liveRate,
              sellingPrice,
              reason,
              message,
              source: 'catalog_check',
              autoPaused,
              acknowledged: false,
              createdAt: checkedAt
            };
            if (!alreadyUnack) {
              newlyTriggeredAlerts.push(newAlert);
            }
          }
        }
      }

      const mergedAlerts = mergeRateAlerts(existingAlerts, newlyTriggeredAlerts);
      setPremiumSettingsForm((prev) => ({
        ...prev,
        providerRateConfigs: updatedConfigs,
        rateAlerts: mergedAlerts,
        lastRateCheckAt: checkedAt
      }));

      await updateGlobalSettings({
        providerRateConfigs: updatedConfigs,
        rateAlerts: mergedAlerts,
        lastRateCheckAt: checkedAt
      });

      if (newlyTriggeredAlerts.length > 0) {
        if (globalSettings?.isRateAlertAudioEnabled ?? true) {
          playRateAlertSignalBeep();
        }
        await dispatchRateSignalNotifications(
          globalSettings,
          'API প্রোভাইডার রেট সতর্কতা!',
          newlyTriggeredAlerts.map((a) => `• ${a.message}`).join('\n')
        );
        if (manual) {
          setRateCheckFeedback({
            type: 'warn',
            text: `সতর্কতা! ${newlyTriggeredAlerts.length}টি সার্ভিসে রেট বৃদ্ধি বা লস ঝুঁকি ধরা পড়েছে!`
          });
        }
      } else if (manual) {
        setRateCheckFeedback({
          type: 'ok',
          text: `চেক সম্পন্ন! ${matchedCount}টি পাবলিক/SMM সার্ভিস রেট যাচাই হয়েছে — নতুন কোনো রেট বৃদ্ধি পাওয়া যায়নি।`
        });
      }
    } catch (err: any) {
      if (manual) {
        setRateCheckFeedback({ type: 'err', text: err?.message || 'রেট চেক করতে সমস্যা হয়েছে।' });
      }
    } finally {
      setIsCheckingRates(false);
    }
  };

  useEffect(() => {
    if (autoCheckTriggeredRef.current) return;
    if (!globalSettings || globalSettings.isRateGuardActive === false) return;
    const lastMs = globalSettings.lastRateCheckAt ? new Date(globalSettings.lastRateCheckAt).getTime() : 0;
    const thirtyMinsAgo = Date.now() - 30 * 60 * 1000;
    if (!lastMs || lastMs < thirtyMinsAgo) {
      autoCheckTriggeredRef.current = true;
      runRateGuardCheck(false);
    }
  }, [globalSettings?.lastRateCheckAt, globalSettings?.isRateGuardActive]);

  const handleAcknowledgeAllRateAlerts = async () => {
    const updated = (globalSettings?.rateAlerts || []).map((a) => ({ ...a, acknowledged: true }));
    setPremiumSettingsForm((prev) => ({ ...prev, rateAlerts: updated }));
    await updateGlobalSettings({ rateAlerts: updated });
  };

  const handleAcknowledgeSingleRateAlert = async (alertId: string) => {
    const updated = (globalSettings?.rateAlerts || []).map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a));
    setPremiumSettingsForm((prev) => ({ ...prev, rateAlerts: updated }));
    await updateGlobalSettings({ rateAlerts: updated });
  };

  const handleSyncExpectedCostFromLastSeen = async (serviceId: number) => {
    const key = String(serviceId);
    const current = activeRateConfigs[key];
    if (!current) return;
    const nextCost = Number(current.lastSeenCost ?? current.expectedCost);
    const updatedConfigs = {
      ...activeRateConfigs,
      [key]: { ...current, expectedCost: nextCost }
    };
    const updatedAlerts = (globalSettings?.rateAlerts || []).map((a) =>
      a.serviceId === serviceId ? { ...a, acknowledged: true } : a
    );
    setPremiumSettingsForm((prev) => ({
      ...prev,
      providerRateConfigs: updatedConfigs,
      rateAlerts: updatedAlerts
    }));
    await updateGlobalSettings({
      providerRateConfigs: updatedConfigs,
      rateAlerts: updatedAlerts
    });
  };

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, isSpecial: false },
    { id: 'rate-guard', label: 'রেট গার্ড (Rate Guard)', icon: ShieldAlert, isSpecial: false },
    { id: 'services', label: 'Services', icon: LayoutGrid, isSpecial: false },
    { id: 'users', label: 'Users', icon: Users, isSpecial: false },
    { id: 'user-approvals', label: 'ইউজার অ্যাপ্রুভ', icon: UserCheck, isSpecial: false },
    { id: 'premium-stats', label: 'Premium Stats', icon: Crown, isSpecial: false },
    { id: 'orders', label: 'Order Management', icon: ShoppingBag, isSpecial: false },
    { id: 'completed-orders', label: 'Completed Orders', icon: CheckCircle, isSpecial: false },
    { id: 'rejected-orders', label: 'Rejected Orders', icon: XCircle, isSpecial: false },
    { id: 'recharge-requests', label: 'Recharge Requests', icon: CreditCard, isSpecial: false },
    { id: 'sub-admins', label: 'Sub-Admin Management', icon: ShieldCheck, isSpecial: false },
    { id: 'notifications', label: 'Notifications', icon: Megaphone, isSpecial: false },
    { id: 'settings', label: 'Settings', icon: Settings, isSpecial: false },
    { id: 'trash', label: 'Trash', icon: Trash2, isSpecial: false },
  ];

  const adminSearchItems = [
    ...navItems,
    { id: 'user-panel', label: 'Switch to User Panel', icon: LayoutDashboard, isSpecial: true },
  ];

  const filteredAdminSearchItems = [
    ...adminSearchItems.filter(item => 
      item.label.toLowerCase().includes(adminSearchQuery.toLowerCase())
    ),
    ...allUsers.filter(u =>
      !isAdminAccount(u) && (
        u.displayName?.toLowerCase().includes(adminSearchQuery.toLowerCase()) ||
        u.email?.toLowerCase().includes(adminSearchQuery.toLowerCase()) ||
        u.userId?.toLowerCase().includes(adminSearchQuery.toLowerCase())
      )
    ).map(u => ({
      id: `user-${u.uid}`,
      label: `User: ${u.displayName || u.email} (${u.userId || 'No ID'})`,
      icon: Users,
      isSpecial: false,
      isUser: true,
      uid: u.uid
    }))
  ];

  const salesData = useMemo(() => {
    const daysCount = revenueRange === '30d' ? 30 : 7;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const parseOrderDate = (createdAt: any): Date | null => {
      if (!createdAt) return null;
      if (typeof createdAt?.toDate === 'function') {
        const d = createdAt.toDate();
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof createdAt?.seconds === 'number') {
        const d = new Date(createdAt.seconds * 1000);
        return isNaN(d.getTime()) ? null : d;
      }
      const d = new Date(createdAt);
      return isNaN(d.getTime()) ? null : d;
    };

    const toDayKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const dayBuckets = new Map<string, { revenue: number; ordersCount: number }>();

    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(todayStart);
      d.setDate(todayStart.getDate() - i);
      dayBuckets.set(toDayKey(d), { revenue: 0, ordersCount: 0 });
    }

    orders.forEach((o) => {
      if (o.status === 'rejected') return;
      if (o.serviceTitle?.toLowerCase().includes('recharge')) return;
      const d = parseOrderDate(o.createdAt);
      if (!d) return;
      const key = toDayKey(d);
      const bucket = dayBuckets.get(key);
      if (bucket) {
        bucket.revenue += Number(o.price) || 0;
        bucket.ordersCount += 1;
      }
    });

    const result: { name: string; fullDate: string; revenue: number; ordersCount: number }[] = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(todayStart);
      d.setDate(todayStart.getDate() - i);
      const key = toDayKey(d);
      const bucket = dayBuckets.get(key) || { revenue: 0, ordersCount: 0 };
      const label =
        daysCount === 7
          ? d.toLocaleDateString('en-US', { weekday: 'short' })
          : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const fullDate = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      result.push({
        name: label,
        fullDate,
        revenue: Math.round(bucket.revenue),
        ordersCount: bucket.ordersCount,
      });
    }

    return result;
  }, [orders, revenueRange]);

  const totalRangeRevenue = useMemo(
    () => salesData.reduce((sum, item) => sum + item.revenue, 0),
    [salesData]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 302 * 1024 * 1024) {
        setOrderResultUploadStatus('Error: সর্বোচ্চ ফাইলের সাইজ ৩০০ MB.');
        return;
      }
      setOrderResultFileObj(file); // Store file object for UI display
      setResultFile(null);
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      setOrderResultUploadStatus(`ফাইল নির্বাচিত (${sizeMb} MB) - অর্ডার সম্পন্ন করুন বাটনে ক্লিক করুন`);
      e.target.value = ''; // Reset input to allow re-selection
    }
  };

  const handleCompleteOrder = async () => {
    if (!completingOrder) return;
    setIsProcessing(true);

    try {
      let finalResultFile = resultFile;

      if (orderResultFileObj && !finalResultFile) {
        setOrderResultUploadStatus('আপলোড হচ্ছে... ০%');
        const file = orderResultFileObj;
        
        finalResultFile = await uploadFile(file, (percent, statusText) => {
          setOrderResultUploadStatus(statusText);
        });
      }

      setOrderResultUploadStatus('অর্ডার সম্পন্ন হচ্ছে...');
      await updateOrderStatus(completingOrder.id!, 'completed', adminNote, finalResultFile ?? undefined, successLinkInput || undefined, isOneTimeDownload);
      
      setCompletingOrder(null);
      setResultFile(null);
      setOrderResultFileObj(null);
      setOrderResultUploadStatus('');
      setAdminNote('Order completed successfully');
      setSuccessLinkInput('');
      setIsOneTimeDownload(false);
      setShowSuccess(true);
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
      if (isQuota) {
        console.warn('AdminPanel: Quota limit notice while completing order. Saved locally.');
        setOrderResultUploadStatus('অর্ডার সম্পন্ন হয়েছে (সেশন ক্যাশে সেভ হয়েছে)');
      } else {
        console.error('Error completing order:', error);
        setOrderResultUploadStatus('Error: ' + (error.message || "ফাইল আপলোড ব্যর্থ হয়েছে"));
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: Order['status']) => {
    await updateOrderStatus(orderId, status, 'Order updated via Admin Panel');
    setShowSuccess(true);
    setSuccessMessage({ title: 'Success!', message: `Order marked as ${status}.` });
  };

  const handleForwardPremiumOrder = async (order: Order) => {
    try {
      await updateOrderStatus(order.id!, 'processing', 'Processing your request');
      setSuccessMessage({ title: 'Success!', message: 'Order marked as processing.' });
      setShowSuccess(true);
    } catch (error: any) {
      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
      if (isQuota) {
        console.warn('AdminPanel: Quota notice while forwarding order.');
        setSuccessMessage({ title: 'Success!', message: 'Order marked as processing (saved locally).' });
        setShowSuccess(true);
      } else {
        console.error('Error updating order:', error);
        alert('Failed to update order status: ' + error);
      }
    }
  };

  // ServiceControls imported from components/ServiceControls.tsx

  return (
    <div
      className={cn(
        "min-h-screen flex font-sans transition-colors duration-200",
        isCosmosDark
          ? "admin-cosmos-theme bg-[#0d0d12] text-[#f4f4f8]"
          : "bg-slate-50 text-slate-900"
      )}
    >
      {/* Sidebar */}
      <aside 
        className={cn(
          "fixed inset-y-0 left-0 z-50 border-r transition-all duration-300 ease-in-out no-print flex flex-col",
          isCosmosDark
            ? "bg-[#14141b] border-white/[0.06]"
            : "bg-white border-slate-200",
          isSidebarOpen ? "w-64" : "w-20"
        )}
      >
        <div className="h-full flex flex-col">
          <div className="p-5 flex items-center justify-between gap-3">
            <div className={cn("flex items-center gap-3 min-w-0", !isSidebarOpen && "hidden")}>
              <Logo className="w-8 h-8 flex-shrink-0" src={globalSettings.logoUrl} />
              <div className="flex flex-col min-w-0">
                <span className={cn("text-lg font-extrabold tracking-tight leading-none mt-0.5 truncate", isCosmosDark ? "text-white" : "text-slate-900")}>
                  {globalSettings.siteName || 'All Services'}
                </span>
                <span className={cn("text-[10px] font-semibold tracking-wider uppercase mt-1 truncate", isCosmosDark ? "text-[#8b7cf8]" : "text-slate-500")}>
                  {globalSettings.siteDescription || 'PLATFORM'}
                </span>
              </div>
            </div>
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className={cn(
                "p-2 rounded-lg transition-colors",
                isCosmosDark ? "text-[#8b8ba6] hover:bg-white/[0.06] hover:text-white" : "hover:bg-slate-100 text-slate-600"
              )}
            >
              {isSidebarOpen ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
            </button>
          </div>

          <nav className="flex-1 px-3 space-y-1 overflow-y-auto custom-scrollbar">
            {navItems.map((item) => {
              const isItemActive = activeTab === item.id || (item.id === 'completed-orders' && activeTab === 'premium-orders');
              return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === 'completed-orders') {
                    setShowCompletedOrdersPicker(true);
                  } else {
                    setActiveTab(item.id);
                  }
                }}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all relative",
                  isItemActive
                    ? isCosmosDark
                      ? "bg-[#20202d] text-white font-semibold shadow-sm"
                      : "bg-indigo-50 text-indigo-600 font-bold"
                    : isCosmosDark
                      ? "text-[#8b8ba6] hover:bg-white/[0.04] hover:text-[#e6e6f2]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <item.icon className={cn("w-5 h-5 flex-shrink-0", isItemActive && isCosmosDark && "text-[#8b7cf8]")} />
                {isSidebarOpen && <span className="flex-1 text-left truncate">{item.label}</span>}
                {item.id === 'user-approvals' && pendingApprovalsCount > 0 && (
                  <span className={cn(
                    "bg-amber-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center animate-pulse",
                    isSidebarOpen ? "px-2 py-0.5 ml-auto" : "absolute top-1.5 right-1.5 w-4 h-4 text-[9px]"
                  )}>
                    {pendingApprovalsCount}
                  </span>
                )}
                {item.id === 'rate-guard' && totalRateSignals > 0 && (
                  <span className={cn(
                    "bg-rose-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center animate-pulse",
                    isSidebarOpen ? "px-2 py-0.5 ml-auto" : "absolute top-1.5 right-1.5 w-4 h-4 text-[9px]"
                  )}>
                    {totalRateSignals}
                  </span>
                )}
              </button>
              );
            })}
          </nav>

          <div className={cn("p-3 border-t space-y-2", isCosmosDark ? "border-white/[0.06]" : "border-slate-200")}>
            <button 
              onClick={handleCopyUserUrl}
              title={isSidebarOpen ? undefined : "ইউজার লিংক কপি (https://all-services-roan.vercel.app/)"}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 group relative",
                isCopiedUserUrl 
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-sm" 
                  : isCosmosDark
                    ? "bg-[#1d1d2a] text-[#c7c0ff] hover:bg-[#252536] border border-white/[0.07]"
                    : "bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100/90 border border-indigo-100 hover:border-indigo-200"
              )}
            >
              {isCopiedUserUrl ? (
                <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0 animate-bounce" />
              ) : (
                <Copy className={cn("w-5 h-5 flex-shrink-0 group-hover:scale-110 transition-transform", isCosmosDark ? "text-[#8b7cf8]" : "text-indigo-600")} />
              )}
              {isSidebarOpen && (
                <div className="flex flex-col items-start text-left min-w-0 flex-1">
                  <span className="text-xs font-bold leading-tight font-bangla truncate">
                    {isCopiedUserUrl ? 'লিংক কপি হয়েছে!' : 'ইউজার লিংক কপি'}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium truncate font-mono">
                    {isCopiedUserUrl ? 'Copied to Clipboard' : 'all-services-roan.vercel.app'}
                  </span>
                </div>
              )}
            </button>

            {isSidebarOpen ? (
              <div className={cn(
                "grid grid-cols-2 p-1 rounded-xl border",
                isCosmosDark ? "bg-[#0e0e14] border-white/[0.06]" : "bg-slate-100 border-slate-200"
              )}>
                <button
                  type="button"
                  onClick={() => setAdminTheme('light')}
                  className={cn(
                    "flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                    !isCosmosDark
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-[#8b8ba6] hover:text-white"
                  )}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => setAdminTheme('dark')}
                  className={cn(
                    "flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                    isCosmosDark
                      ? "bg-[#20202d] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Moon className="w-3.5 h-3.5 text-[#8b7cf8]" />
                  Dark
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAdminTheme(isCosmosDark ? 'light' : 'dark')}
                title={isCosmosDark ? "Switch to Light theme" : "Switch to Dark theme"}
                className={cn(
                  "w-full flex items-center justify-center p-2.5 rounded-xl transition-colors",
                  isCosmosDark ? "bg-[#0e0e14] text-[#8b7cf8] hover:bg-[#20202d]" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                )}
              >
                {isCosmosDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            )}

            <button 
              onClick={onSignOut}
              title={isSidebarOpen ? undefined : "Logout"}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors",
                isCosmosDark ? "text-rose-400 hover:bg-rose-500/10" : "text-red-600 hover:bg-red-50"
              )}
            >
              <LogOut className="w-5 h-5 flex-shrink-0" />
              {isSidebarOpen && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className={cn("flex-1 flex flex-col min-w-0 overflow-hidden transition-all duration-300", isSidebarOpen ? "ml-64" : "ml-20")}>
        {/* Header */}
        <header className={cn(
          "h-16 border-b flex items-center justify-between px-4 lg:px-8 sticky top-0 z-40 no-print",
          isCosmosDark
            ? "bg-[#0d0d12]/95 backdrop-blur-md border-white/[0.06]"
            : "bg-white border-slate-200"
        )}>
          <div className="flex items-center gap-4 min-w-0">
            <h2 className={cn("text-lg font-bold tracking-tight truncate hidden sm:block", isCosmosDark ? "text-white" : "text-slate-900")}>
              {navItems.find(n => n.id === activeTab)?.label || 'Dashboard'}
            </h2>

            {activeTab !== 'dashboard' && (
              <button 
                onClick={() => setActiveTab('dashboard')}
                className={cn(
                  "hidden sm:flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors border flex-shrink-0",
                  isCosmosDark
                    ? "text-[#a395ff] bg-[#1a1a26] border-white/[0.08] hover:bg-[#222232]"
                    : "text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 border-transparent hover:border-indigo-100"
                )}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Dashboard
              </button>
            )}

            <div className="relative hidden md:block ml-2">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search (try 'User Panel')..." 
                value={adminSearchQuery || ''}
                onChange={(e) => {
                  setAdminSearchQuery(e.target.value);
                  setShowAdminSearchResults(true);
                }}
                onFocus={() => setShowAdminSearchResults(true)}
                className={cn(
                  "pl-10 pr-4 py-2 rounded-xl text-sm w-64 focus:ring-2 transition-all outline-none",
                  isCosmosDark
                    ? "bg-[#171722] border border-white/[0.07] text-[#f4f4f8] placeholder-[#6c6c86] focus:ring-[#7c6cf6]"
                    : "bg-slate-100 border-none focus:ring-indigo-500"
                )}
              />
              
              <AnimatePresence>
                {showAdminSearchResults && adminSearchQuery && (
                  <>
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowAdminSearchResults(false)}
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50 py-2"
                    >
                      {filteredAdminSearchItems.length > 0 ? (
                        filteredAdminSearchItems.map((item) => (
                          <button
                            key={item.id}
                            onClick={() => {
                              if (item.id === 'user-panel') {
                                setIsAdminViewingUserPanel(true);
                              } else if ((item as any).isUser) {
                                const uid = (item as any).uid;
                                const user = allUsers.find(u => u.uid === uid);
                                if (user) {
                                  // Set the user profile to the selected user and switch to user panel
                                  // Assuming there's a way to set the current user context
                                  // Based on existing code, setting userProfile might work if it's passed down
                                  // But for now, we'll use the existing admin viewing mechanism
                                  // We need to make sure the UserPanel component receives the correct user
                                  // For now, let's just trigger the admin view
                                  setIsAdminViewingUserPanel(true);
                                  // You might need to add a state to track which user is being viewed
                                  // and pass it to UserPanel
                                }
                              } else {
                                setActiveTab(item.id);
                              }
                              setAdminSearchQuery('');
                              setShowAdminSearchResults(false);
                            }}
                            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors text-left"
                          >
                            <div className={cn("p-1.5 rounded-lg", item.isSpecial ? "bg-indigo-100 text-indigo-600" : "bg-slate-100 text-slate-600")}>
                              <item.icon className="w-4 h-4" />
                            </div>
                            <span className={cn("text-sm font-medium", item.isSpecial ? "text-indigo-600" : "text-slate-700")}>
                              {item.label}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="px-4 py-3 text-sm text-slate-500 text-center">
                          No results found
                        </div>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {onRefreshData && (
              <button
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                className={cn(
                  "p-2 hover:bg-slate-100 rounded-full transition-all group",
                  isRefreshing && "opacity-50"
                )}
                title="Refresh dashboard data (saves quota)"
              >
                <RotateCcw className={cn("w-5 h-5 text-slate-500", isRefreshing && "animate-spin")} />
              </button>
            )}
            <div className="relative">
              <button 
                onClick={() => setShowNotifications(!showNotifications)}
                className="p-2 hover:bg-slate-100 rounded-full relative"
              >
                <Bell className="w-5 h-5 text-slate-600" />
                {orders.some(o => o.status === 'pending') && (
                  <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white" />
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
                        <h3 className="font-bold text-slate-800">New Orders</h3>
                        <span className="text-[10px] bg-amber-500/10 text-amber-600 px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
                          Pending
                        </span>
                      </div>
                      <div className="max-h-[400px] overflow-y-auto">
                        {orders.filter(o => o.status === 'pending').length === 0 ? (
                          <div className="p-8 text-center">
                            <Bell className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                            <p className="text-sm text-slate-500">No pending orders</p>
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-50">
                            {orders.filter(o => o.status === 'pending').slice(0, 5).map((order, i) => (
                              <div key={order.id || `pending-${i}`} className="p-4 hover:bg-slate-50 transition-colors">
                                <div className="flex gap-3">
                                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                                    <Clock className="w-4 h-4" />
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                      <p className="text-sm font-bold text-slate-800">
                                        {order.serviceTitle}
                                      </p>
                                    </div>
                                    <p className="text-xs text-slate-500 line-clamp-1">
                                      User: {order.userEmail}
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
                      {orders.filter(o => o.status === 'pending').length > 0 && (
                        <button 
                          onClick={() => {
                            setActiveTab('orders');
                            setShowNotifications(false);
                          }}
                          className="w-full p-3 text-xs text-center text-indigo-600 hover:text-indigo-700 bg-slate-50 font-bold transition-colors"
                        >
                          View All Pending Orders
                        </button>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            <div className="flex items-center gap-3 pl-4 border-l border-slate-200">
              <div className="text-right hidden sm:block">
                <p className="text-sm font-semibold">{userProfile?.displayName || 'Admin User'}</p>
                <p className="text-xs text-slate-500 capitalize">{userProfile?.role || 'Super Admin'}</p>
              </div>
              <img 
                src={userProfile?.photoURL || 'https://ui-avatars.com/api/?name=Admin&background=random'} 
                alt="Avatar" 
                className="w-10 h-10 rounded-full border-2 border-indigo-100 object-cover"
                referrerPolicy="no-referrer"
              />
              <button 
                onClick={onSignOut}
                className="p-2 hover:bg-red-50 rounded-full text-slate-400 hover:text-red-500 transition-all"
                title="Sign Out"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div ref={mainContentRef} className="flex-1 overflow-y-auto p-4 lg:p-8 scroll-smooth">
          <div className="max-w-7xl mx-auto">
            {totalRateSignals > 0 && (
              <div className="mb-6 bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 text-white p-4 sm:p-5 rounded-2xl shadow-lg shadow-rose-500/25 border border-rose-400/50 animate-in fade-in duration-300">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-6 h-6 text-yellow-200 animate-bounce" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="font-black text-base sm:text-lg tracking-tight flex items-center gap-2">
                        API প্রোভাইডার রেট / লস সতর্কতা সিগনাল! ({totalRateSignals})
                      </h3>
                      <div className="text-xs sm:text-sm text-rose-50 space-y-1">
                        {unacknowledgedRateAlerts.slice(0, 3).map((al) => (
                          <p key={al.id} className="font-medium">• {al.message}</p>
                        ))}
                        {riskyServiceEvaluations
                          .filter((r) => !unacknowledgedRateAlerts.some((a) => a.serviceId === r.cfg.serviceId))
                          .slice(0, 3)
                          .map((r) => (
                            <p key={r.cfg.serviceId} className="font-medium">
                              • {r.cfg.serviceLabel}: প্রোভাইডার খরচ ৳{r.evalResult.effectiveCost}, আপনার বিক্রয় মূল্য ৳{r.evalResult.sellingPrice} ({r.evalResult.netProfit <= 0 ? 'লস ঝুঁকি!' : 'লাভ কম'})
                            </p>
                          ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('rate-guard')}
                      className="px-4 py-2 bg-white text-rose-700 hover:bg-rose-50 text-xs font-black rounded-xl transition-all shadow-sm cursor-pointer"
                    >
                      রেট গার্ড ও দাম ঠিক করুন
                    </button>
                    {unacknowledgedRateAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAcknowledgeAllRateAlerts}
                        className="px-3 py-2 bg-black/20 hover:bg-black/30 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
                      >
                        সিগনাল ক্লিয়ার করুন
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'dashboard' && (
              <div className="space-y-8">
                {/* Page Title */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Dashboard Overview</h1>
                    <p className="text-slate-500">Welcome back, {userProfile?.displayName}.</p>
                  </div>
                  <button 
                    onClick={() => setReportModalOpen(true)}
                    className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-indigo-700 transition-colors flex items-center gap-2 w-fit"
                  >
                    Download Report
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Recent Orders Alert (Last 48 Hours) */}
                {(() => {
                  const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
                  const recentOrders = orders.filter(o => {
                    const orderDate = o.createdAt?.toDate?.() || new Date();
                    return orderDate > fortyEightHoursAgo && o.status === 'pending';
                  });

                  if (recentOrders.length > 0) {
                    return (
                      <motion.div 
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="bg-amber-50 border border-amber-200 p-4 rounded-2xl flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                            <Bell className="w-5 h-5 animate-bounce" />
                          </div>
                          <div>
                            <h4 className="font-bold text-amber-900 text-sm">Recent Order Alert!</h4>
                            <p className="text-xs text-amber-700">Total <span className="font-bold">{recentOrders.length}</span> new orders in the last 2 days.</p>
                          </div>
                        </div>
                        <button 
                          onClick={() => {
                            setActiveTab('orders');
                            setAdminSearchQuery(''); // Clear search to see all
                          }}
                          className="px-4 py-2 bg-amber-600 text-white text-xs font-bold rounded-xl hover:bg-amber-700 transition-all shadow-sm active:scale-95"
                        >
                          View Orders
                        </button>
                      </motion.div>
                    );
                  }
                  return null;
                })()}

                {/* Stats Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                      {(() => {
                        const startOfToday = new Date();
                        startOfToday.setHours(0, 0, 0, 0);

                        const todaysOrders = orders.filter(o => {
                          if (!o.createdAt) return false;
                          const orderDate = o.createdAt.toDate ? o.createdAt.toDate() : new Date(o.createdAt as any);
                          return orderDate >= startOfToday;
                        });

                        const todaysServiceOrders = todaysOrders.filter(o => !o.serviceTitle?.toLowerCase().includes('recharge'));

                        const todayRevenue = todaysServiceOrders.reduce((acc, o) => {
                          if (o.status !== 'rejected') {
                              return acc + o.price;
                          }
                          return acc;
                        }, 0);

                        const totalOrders = todaysServiceOrders.length;
                        const pendingOrders = todaysServiceOrders.filter(o => o.status === 'pending').length;
                        const canceledOrders = todaysServiceOrders.filter(o => o.status === 'rejected').length;
                        const completedOrders = todaysServiceOrders.filter(o => o.status === 'completed').length;
                        
                        const pendingRecharges = todaysOrders.filter(o => o.serviceTitle?.toLowerCase().includes('recharge') && o.status === 'pending').length;
                        const canceledRecharges = todaysOrders.filter(o => o.serviceTitle?.toLowerCase().includes('recharge') && o.status === 'rejected').length;
                        const approvedRecharges = todaysOrders.filter(o => o.serviceTitle?.toLowerCase().includes('recharge') && o.status === 'completed').length;

                        return [
                          { label: 'Total Revenue', value: `৳${todayRevenue.toLocaleString()}`, change: '+12%', icon: DollarSign, color: 'text-emerald-600', bg: 'bg-emerald-100', tab: 'dashboard' },
                          { label: 'Total Users', value: userProfile.role === 'admin' ? allUsers.filter(u => !isAdminAccount(u)).length.toString() : '***', change: userProfile.role === 'admin' ? '+5%' : 'Hidden', icon: Users, color: 'text-blue-600', bg: 'bg-blue-100', tab: 'users', restricted: userProfile.role !== 'admin' },
                          { label: 'Total Orders', value: totalOrders.toString(), change: '+15%', icon: ShoppingBag, color: 'text-purple-600', bg: 'bg-purple-100', tab: 'orders' },
                          { label: 'Pending Orders', value: pendingOrders.toString(), change: 'Action Required', icon: Clock, color: 'text-orange-600', bg: 'bg-orange-100', tab: 'orders' },
                          { label: 'Completed Orders', value: completedOrders.toString(), change: 'Completed', icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-100', tab: 'completed-orders' },
                          { label: 'Canceled Orders', value: canceledOrders.toString(), change: 'Canceled', icon: XCircle, color: 'text-red-600', bg: 'bg-red-100', tab: 'rejected-orders' },
                          { label: 'Recharge Requests', value: pendingRecharges.toString(), change: 'Action Required', icon: CreditCard, color: 'text-amber-600', bg: 'bg-amber-100', tab: 'recharge-requests' },
                          { label: 'Recharge Approved', value: approvedRecharges.toString(), change: 'Completed', icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-100', tab: 'recharge-requests' },
                          { label: 'Canceled Recharges', value: canceledRecharges.toString(), change: 'Canceled', icon: XCircle, color: 'text-red-600', bg: 'bg-red-100', tab: 'recharge-requests' },
                        ].map((stat, i) => (
                          <motion.div
                            key={stat.label}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.1 }}
                            onClick={() => {
                              if ((stat as any).restricted) {
                                alert("মেইন এডমিন ব্যাতিত কেউ দেখতে পারবে না");
                                return;
                              }
                              if (stat.label === 'Completed Orders') {
                                setShowCompletedOrdersPicker(true);
                              } else if (stat.tab !== 'dashboard') {
                                setActiveTab(stat.tab);
                              }
                            }}
                        className={cn("bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow", stat.tab !== 'dashboard' && "cursor-pointer")}
                      >
                      <div className="flex items-center justify-between mb-4">
                        <div className={cn("p-2 rounded-xl", stat.bg)}>
                          <stat.icon className={cn("w-6 h-6", stat.color)} />
                        </div>
                        <span className={cn(
                          "text-xs font-medium px-2 py-1 rounded-full",
                          stat.change.includes('+') ? "bg-emerald-50 text-emerald-600" : "bg-orange-50 text-orange-600"
                        )}>
                          {stat.change}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                      <h3 className="text-2xl font-bold mt-1">{stat.value}</h3>
                    </motion.div>
                  ));
                  })()}
                </div>

                {/* Charts Section */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                    <div className="flex items-center justify-between gap-4 mb-6">
                      <div>
                        <h3 className="font-bold text-lg">Revenue Growth</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {revenueRange === '30d' ? 'Last 30 days' : 'Last 7 days'} total: ৳{totalRangeRevenue.toLocaleString()}
                        </p>
                      </div>
                      <select
                        value={revenueRange}
                        onChange={(e) => setRevenueRange(e.target.value as '7d' | '30d')}
                        aria-label="Select revenue growth range"
                        className="bg-slate-50 border border-slate-200 text-sm rounded-lg px-3 py-1.5 outline-none cursor-pointer"
                      >
                        <option value="7d">Last 7 days</option>
                        <option value="30d">Last 30 days</option>
                      </select>
                    </div>
                    <div style={{ width: '100%', height: 300, minWidth: 200, minHeight: 300 }}>
                      <ResponsiveContainer width="100%" height={300}>
                        <AreaChart data={salesData}>
                          <defs>
                            <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={isCosmosDark ? "#8b7cf8" : "#4f46e5"} stopOpacity={isCosmosDark ? 0.38 : 0.1}/>
                              <stop offset="95%" stopColor={isCosmosDark ? "#8b7cf8" : "#4f46e5"} stopOpacity={0}/>
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isCosmosDark ? "rgba(255,255,255,0.06)" : "#f1f5f9"} />
                          <XAxis
                            dataKey="name"
                            axisLine={false}
                            tickLine={false}
                            interval={revenueRange === '30d' ? 4 : 0}
                            tick={{fill: isCosmosDark ? '#8b8ba6' : '#94a3b8', fontSize: 12}}
                            dy={10}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(val) => `৳${val}`}
                            tick={{fill: isCosmosDark ? '#8b8ba6' : '#94a3b8', fontSize: 12}}
                          />
                          <Tooltip
                            formatter={(value: any, _name: any, props: any) => [
                              `৳${Number(value || 0).toLocaleString()} (${props?.payload?.ordersCount || 0} orders)`,
                              'Revenue'
                            ]}
                            labelFormatter={(_label: any, payload: any) => payload?.[0]?.payload?.fullDate || _label}
                            contentStyle={isCosmosDark
                              ? { backgroundColor: '#12121a', borderRadius: '12px', border: '1px solid rgba(139,124,248,0.35)', color: '#f4f4f8', boxShadow: '0 12px 24px -4px rgb(0 0 0 / 0.5)' }
                              : { backgroundColor: '#fff', borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }
                            }
                          />
                          <Area type="monotone" dataKey="revenue" stroke={isCosmosDark ? "#8b7cf8" : "#4f46e5"} strokeWidth={3} fillOpacity={1} fill="url(#colorRevenue)" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                    <h3 className="font-bold text-lg mb-6">Recent Activity</h3>
                    <div className="space-y-6">
                      {orders.slice(0, 4).map((order, i) => (
                        <div key={order.id || `activity-${i}`} className="flex gap-4">
                          <div className="relative">
                            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center">
                              <ShoppingBag className="w-5 h-5 text-indigo-600" />
                            </div>
                            <div className="absolute top-10 left-1/2 -translate-x-1/2 w-px h-6 bg-slate-200"></div>
                          </div>
                          <div>
                            <p className="text-sm font-semibold">{order.serviceTitle}</p>
                            <p className="text-xs text-slate-500">Order by {order.userEmail}</p>
                            <p className="text-[10px] text-slate-400 mt-1">{order.createdAt?.toDate?.()?.toLocaleString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button 
                      onClick={() => setActiveTab('orders')}
                      className="w-full mt-6 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                    >
                      View All Activity
                    </button>
                  </div>
                </div>

                {/* Users Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="font-bold text-lg">Recent Users</h3>
                    <button 
                      onClick={() => setActiveTab('users')}
                      className="text-sm font-medium text-indigo-600 hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50">
                          <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">User</th>
                          <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Role</th>
                          <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Balance</th>
                          <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right font-bangla">Joined At / জয়েনিং সময়</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {allUsers.filter(u => !isAdminAccount(u)).slice(0, 5).map((u, i) => (
                          <tr key={u.uid || `recent-user-${i}`} className="hover:bg-slate-50 transition-colors group">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <img src={u.photoURL} alt="" className="w-10 h-10 rounded-full" referrerPolicy="no-referrer" />
                                <div>
                                  <p className="text-sm font-semibold">{u.displayName || 'Unknown User'}</p>
                                  <p className="text-xs text-slate-500">{u.email}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm text-slate-600 capitalize">{u.role}</span>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-emerald-600">৳{u.balance.toLocaleString()}</span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              {(() => {
                                if (!u.createdAt) {
                                  return <span className="text-xs text-slate-400 font-medium">Unknown</span>;
                                }
                                const dateVal = u.createdAt.toDate ? u.createdAt.toDate() : new Date(u.createdAt);
                                
                                const daysInBengali = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
                                const dayNameBn = daysInBengali[dateVal.getDay()];
                                
                                const dayNameEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dateVal.getDay()];
                                const dateStrEn = dateVal.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                                const timeStrEn = dateVal.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
                                
                                return (
                                  <div className="flex flex-col items-end text-right">
                                    <div className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md inline-block text-right mb-0.5">
                                      {dayNameBn} • {dayNameEn}
                                    </div>
                                    <span className="text-xs font-semibold text-slate-700">{dateStrEn}</span>
                                    <span className="text-[10px] text-slate-500 font-mono">{timeStrEn}</span>
                                  </div>
                                );
                              })()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'services' && (
              <div className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Service Management</h1>
                    <p className="text-slate-500">Add, edit, and manage all platform services.</p>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input 
                        type="text" 
                        placeholder="Search services..." 
                        value={serviceSearchQuery || ''}
                        onChange={(e) => setServiceSearchQuery(e.target.value)}
                        className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                      />
                    </div>
                    <button 
                      onClick={() => {
                        setEditingService(null);
                        setIsServiceModalOpen(true);
                      }}
                      className="bg-indigo-600 text-white px-6 py-2 rounded-full font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95 flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4" />
                      Add Service
                    </button>
                  </div>
                </div>

                {/* Category Filter */}
                <div className="flex items-center bg-white border border-slate-200 rounded-full p-1 shadow-sm overflow-x-auto max-w-full no-scrollbar">
                  <div className="flex items-center px-4 sticky left-0 bg-white border-r border-slate-100 mr-2">
                    <Filter className="w-4 h-4 text-slate-400 mr-2" />
                    <span className="text-sm font-bold text-slate-600">Category:</span>
                  </div>
                  {['All', 'NID', 'Certificate', 'Biometric', 'Location', 'Passport', 'Server', 'Tax', 'Government', 'Social', 'Premium'].map((filter) => (
                    <button
                      key={filter}
                      onClick={() => setServiceCategoryFilter(filter)}
                      className={cn(
                        "px-6 py-1.5 rounded-full text-sm font-bold transition-all whitespace-nowrap",
                        serviceCategoryFilter === filter 
                          ? "bg-indigo-600 text-white shadow-sm" 
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {filter}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {products.filter(p => {
                    const matchesSearch = p.titleEn?.toLowerCase().includes(serviceSearchQuery.toLowerCase()) || 
                                        p.titleBn?.toLowerCase().includes(serviceSearchQuery.toLowerCase());
                    const matchesCategory = serviceCategoryFilter === 'All' || p.category?.toLowerCase() === serviceCategoryFilter.toLowerCase();
                    return matchesSearch && matchesCategory;
                  }).sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0)).map((product, i) => {
                    const IconComponent = product.iconName && icons[product.iconName as keyof typeof icons] 
                      ? icons[product.iconName as keyof typeof icons] 
                      : (product.icon || LayoutGrid);
                    
                    return (
                    <motion.div
                      key={product.id || `product-${i}`}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05 }}
                      className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all group overflow-hidden flex flex-col"
                    >
                      <div className="p-5 flex-1">
                        <div className="flex items-start justify-between mb-4">
                          <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center text-white shadow-lg", product.color || 'bg-indigo-500')}>
                            <IconComponent className="w-6 h-6" />
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => updateProduct(product.id, { isActive: !product.isActive })}
                              className={cn(
                                "p-2 rounded-lg transition-all",
                                product.isActive ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400"
                              )}
                              title={product.isActive ? "Active" : "Inactive"}
                            >
                              {product.isActive ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        
                        <h3 className="font-bold text-slate-900 mb-1">{product.titleBn}</h3>
                        <p className="text-[13px] text-slate-400 font-medium mb-3">{product.titleEn}</p>
                        
                        <div className="space-y-2 mb-4">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <Clock className="w-3 h-3" />
                            <span>{product.deliveryTime || 'Standard Delivery'}</span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <Tag className="w-3 h-3" />
                            <span>{product.category}</span>
                          </div>
                        </div>

                        {product.shortDescription && (
                          <p className="text-xs text-slate-500 line-clamp-2 mb-4">{product.shortDescription}</p>
                        )}
                      </div>

                      <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                        <button 
                          onClick={() => {
                            setEditingService(product);
                            setIsServiceModalOpen(true);
                          }}
                          className="flex-1 flex items-center justify-center gap-2 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-all"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit Details
                        </button>
                        <button 
                          onClick={() => {
                            if (confirm('Are you sure you want to delete this service?')) {
                              deleteProduct(product.id);
                            }
                          }}
                          className="p-2 bg-white border border-slate-200 rounded-xl text-red-500 hover:bg-red-50 transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                  )})}
                </div>
              </div>
            )}


            {activeTab === 'orders' && (
              <div className="space-y-8">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Order Management</h1>
                    <p className="text-slate-500">Review and process user service requests.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search orders..." 
                      value={orderSearchQuery || ''}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Info</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order ID</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">User (ID)</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Data</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order & Approve Date</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredOrders.map((order, i) => (
                          <tr key={order.id || `order-${i}`} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900">
                                {order.serviceTitle}
                              </p>
                              <p className="text-xs font-bold text-emerald-600 mt-0.5">৳{order.price || 0}</p>
                              {order.category && <span className="text-[10px] text-slate-400 block">{order.category}</span>}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-xs bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg border border-indigo-100">
                                  A{order.id?.slice(0, 3)}
                                </span>
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(order.id || '');
                                    alert('Order ID কপি করা হয়েছে: ' + (order.id || ''));
                                  }}
                                  className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                                  title="Copy full Order ID"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono block mt-0.5 max-w-[120px] truncate" title={order.id}>
                                {order.id}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600 font-medium">{order.userEmail}</p>
                              <p className="text-[10px] text-indigo-600 font-mono font-bold mt-1">ID: {allUsers.find(u => u.uid === order.uid)?.userId || 'N/A'}</p>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-2">
                                {order.data && (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-xs text-slate-600 font-mono relative group max-h-32 overflow-y-auto w-64 md:w-80">
                                    {order.data}
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(order.data || '');
                                      }}
                                      className="absolute top-1 right-1 p-1.5 bg-white border border-slate-200 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity hover:text-indigo-600 hover:border-indigo-200 shadow-sm"
                                      title="Copy Data"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                                {(!order.data && (!order.fileURLs || order.fileURLs.length === 0)) && '-'}
                                {order.fileURLs && order.fileURLs.length > 0 && (
                                  <div className="grid gap-1 mt-2">
                                    {order.fileURLs.map((url, urlIndex) => (
                                      <button
                                        key={`file-${urlIndex}`}
                                        onClick={() => {
                                          const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                          const ext = getExtensionFromUrl(url);
                                          downloadFile(url, `${safeTitle}_user_file_${urlIndex + 1}.${ext}`);
                                        }}
                                        className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 bg-indigo-50 p-1.5 rounded-md border border-indigo-100 w-max"
                                      >
                                        <Download className="w-3 h-3" />
                                        Document {urlIndex + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="text-xs space-y-1.5">
                                {/* 1. Order Date */}
                                {(() => {
                                  const ordF = formatDateTime(order.createdAt || order.date);
                                  if (ordF) {
                                    return (
                                      <div>
                                        <div className="font-semibold text-slate-800 flex items-center gap-1">
                                          <Calendar className="w-3 h-3 text-indigo-500 shrink-0" />
                                          <span>{ordF.dateStr}</span>
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-mono pl-4">
                                          {ordF.timeStr}
                                        </div>
                                      </div>
                                    );
                                  }
                                  return <span className="text-slate-400">{order.date || 'N/A'}</span>;
                                })()}

                                {/* 2. Approve Date */}
                                {(() => {
                                  const apprVal = order.approvedAt || order.completedAt || (order.status === 'completed' ? order.updatedAt : null);
                                  const apprF = formatDateTime(apprVal);
                                  if (apprF) {
                                    return (
                                      <div className="pt-1.5 border-t border-slate-100">
                                        <div className="font-semibold text-emerald-700 flex items-center gap-1">
                                          <CheckCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                          <span>{apprF.dateStr}</span>
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-mono pl-4">
                                          {apprF.timeStr}
                                        </div>
                                      </div>
                                    );
                                  }
                                  if (order.status === 'completed') {
                                    return (
                                      <div className="pt-1.5 border-t border-slate-100 text-[10px] font-bold text-emerald-700 flex items-center gap-1">
                                        <CheckCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                        <span>অনুমোদিত</span>
                                      </div>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={cn(
                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                order.status === 'pending' ? "bg-amber-100 text-amber-700" :
                                order.status === 'processing' ? "bg-blue-100 text-blue-700" :
                                order.status === 'completed' ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                              )}>
                                {order.status}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={async () => {
                                    try {
                                      await updateOrderStatus(order.id!, 'processing', 'Processing your request');
                                      setSuccessMessage({ title: 'Success!', message: 'Order marked as processing.' });
                                      setShowSuccess(true);
                                    } catch (error: any) {
                                      const isQuota = error?.code === 'resource-exhausted' || error?.message?.toLowerCase()?.includes('quota');
                                      if (isQuota) {
                                        console.warn('AdminPanel: Quota notice while marking processing.');
                                        setSuccessMessage({ title: 'Success!', message: 'Order marked as processing (saved locally).' });
                                        setShowSuccess(true);
                                      } else {
                                        console.error('Error updating status:', error);
                                        alert('Failed to mark order as processing: ' + error);
                                      }
                                    }
                                  }}
                                  className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
                                  title="Mark Processing"
                                >
                                  <Zap className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => setCompletingOrder(order)}
                                  className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 transition-colors"
                                  title="Mark Completed"
                                >
                                  <CheckCircle className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => {
                                    const newData = prompt("Edit order data:", order.data);
                                    if (newData !== null) {
                                      updateOrderStatus(order.id!, order.status, order.adminNote || '', newData);
                                    }
                                  }}
                                  className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors"
                                  title="Edit Data"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button 
                                  onClick={() => {
                                    setRejectionNote('Order rejected. Please contact support');
                                    setRejectPrompt({ id: order.id!, defaultNote: 'Order rejected. Please contact support' });
                                  }}
                                  className="p-1.5 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-colors"
                                  title="Reject Order"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => setDeleteConfirm({ type: 'order', id: order.id! })}
                                  className="p-1.5 bg-slate-50 text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                                  title="Delete Order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                                 <button 
                                   onClick={() => {
                                     const textToCopy = `Order: ${order.serviceTitle}\nData: ${order.data || "N/A"}`;
                                     navigator.clipboard.writeText(textToCopy).then(() => {
                                       alert("Order details copied to clipboard!");
                                     }).catch(err => {
                                       console.error('Failed to copy: ', err);
                                     });
                                   }}
                                   className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
                                   title="Copy Order Data"
                                 >
                                   <Copy className="w-4 h-4" />
                                 </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'premium-orders' && (
              <div className="space-y-8 animate-in fade-in duration-500">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-indigo-600">Premium Orders</h1>
                    <p className="text-slate-500">Manage all premium service requests.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search premium orders..." 
                      value={orderSearchQuery || ''}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-t-4 border-t-indigo-500">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Info</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">User (ID)</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Data</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Result</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPremiumOrders.length > 0 ? filteredPremiumOrders.map((order, i) => (
                          <tr key={order.id || `premium-${i}`} className="hover:bg-indigo-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900 border-l-4 border-indigo-500 pl-3">
                                {order.serviceTitle}
                              </p>
                              <p className="text-[10px] text-slate-400 pl-4">৳{order.price || 0} • {order.createdAt?.toDate?.()?.toLocaleString()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">{order.userEmail}</p>
                              <p className="text-[10px] text-indigo-600 font-mono font-bold mt-1">ID: {allUsers.find(u => u.uid === order.uid)?.userId || 'N/A'}</p>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-2">
                                {order.data && (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-xs text-slate-600 font-mono relative group max-h-32 overflow-y-auto w-48 md:w-64">
                                    {order.data}
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(order.data || '');
                                      }}
                                      className="absolute top-1 right-1 p-1.5 bg-white border border-slate-200 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity hover:text-indigo-600 hover:border-indigo-200 shadow-sm"
                                      title="Copy Data"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                                {(!order.data && (!order.fileURLs || order.fileURLs.length === 0)) && '-'}
                                {order.fileURLs && order.fileURLs.length > 0 && (
                                  <div className="grid gap-1 mt-2">
                                    {order.fileURLs.map((url, urlIndex) => (
                                      <button
                                        key={`file-premium-${urlIndex}`}
                                        onClick={() => {
                                          const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                          const ext = getExtensionFromUrl(url);
                                          downloadFile(url, `${safeTitle}_user_file_${urlIndex + 1}.${ext}`);
                                        }}
                                        className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 bg-indigo-50 p-1.5 rounded-md border border-indigo-100 w-max"
                                      >
                                        <Download className="w-3 h-3" />
                                        Document {urlIndex + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              {order.resultFile ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold uppercase">File attached</span>
                                  <button 
                                    onClick={() => {
                                      if (order.resultFile?.startsWith('data:')) {
                                        const win = window.open();
                                        if (win) {
                                          const isImage = order.resultFile?.startsWith('data:image/');
                                          win.document.write(`
                                            <html>
                                              <head>
                                                <title>Result Preview - A4</title>
                                                <style>
                                                  @page { size: A4; margin: 0; }
                                                  body { 
                                                    margin: 0; 
                                                    background: #515559; 
                                                    display: flex; 
                                                    flex-direction: column; 
                                                    align-items: center; 
                                                    padding: 40px 0;
                                                    min-height: 100vh;
                                                    font-family: sans-serif;
                                                  }
                                                  .a4-page {
                                                    background: white;
                                                    width: 210mm;
                                                    min-height: 297mm;
                                                    box-shadow: 0 0 20px rgba(0,0,0,0.4);
                                                    display: flex;
                                                    flex-direction: column;
                                                    justify-content: flex-start;
                                                    align-items: center;
                                                    position: relative;
                                                  }
                                                  .content {
                                                    width: 100%;
                                                    display: block;
                                                    border: none;
                                                  }
                                                  iframe.content {
                                                    height: 297mm;
                                                  }
                                                  .toolbar {
                                                    margin-bottom: 20px;
                                                    display: flex;
                                                    gap: 15px;
                                                    position: sticky;
                                                    top: 20px;
                                                    z-index: 100;
                                                  }
                                                  button {
                                                    padding: 8px 16px;
                                                    background: #1a73e8;
                                                    color: white;
                                                    border: none;
                                                    border-radius: 4px;
                                                    cursor: pointer;
                                                    font-weight: bold;
                                                    box-shadow: 0 2px 4px rgba(0,0,0,0.2);
                                                  }
                                                  button:hover { background: #1557b0; }
                                                  @media print {
                                                    body { background: white; padding: 0; }
                                                    .a4-page { box-shadow: none; width: 210mm; height: 297mm; }
                                                    .toolbar { display: none; }
                                                  }
                                                </style>
                                              </head>
                                              <body>
                                                <div class="toolbar">
                                                  <button onclick="window.print()">Print / Download</button>
                                                  <button onclick="window.close()">Close</button>
                                                </div>
                                                <div class="a4-page">
                                                  ${isImage ? `<img src="${order.resultFile}" class="content">` : `<iframe src="${order.resultFile}" class="content"></iframe>`}
                                                </div>
                                              </body>
                                            </html>
                                          `);
                                          win.document.close();
                                        } else {
                                          alert("Popup blocked! Please allow popups for this site.");
                                        }
                                      } else {
                                        const link = document.createElement('a');
                                        link.href = order.resultFile!;
                                        link.target = '_blank';
                                        link.click();
                                      }
                                    }}
                                    className="p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
                                    title="View Result File"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    onClick={() => {
                                      if (!order.resultFile) return;
                                      const ext = getExtensionFromUrl(order.resultFile);
                                      const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                      downloadFile(order.resultFile, `${safeTitle}_${order.id}.${ext}`);
                                    }}
                                    className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                                    title="Download Result File"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : order.successLink ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold uppercase inline-block w-max">Link Available</span>
                                  <a href={order.successLink} target="_blank" rel="noreferrer" className="p-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors" title="Open Link">
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                  <button 
                                    onClick={() => {
                                      navigator.clipboard.writeText(order.successLink || '');
                                      alert('Link copied!');
                                    }}
                                    className="p-1.5 bg-slate-600 text-white rounded-lg hover:bg-slate-700 transition-colors"
                                    title="Copy Link"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400 italic">No file</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${order.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : order.status === 'processing' ? 'bg-blue-100 text-blue-700' : order.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                {order.status}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right flex items-center justify-end gap-1.5">
                              <button 
                                onClick={() => handleForwardPremiumOrder(order)}
                                className="p-2 bg-slate-50 text-blue-500 rounded-xl hover:bg-blue-50 transition-colors">
                                <Zap className="w-4 h-4" />
                              </button>
                              {order.status === 'pending' || order.status === 'processing' ? (
                                <>
                                  <button 
                                    onClick={() => setCompletingOrder(order)}
                                    className="p-2 bg-emerald-50 text-emerald-600 rounded-xl hover:bg-emerald-100 transition-colors"
                                  >
                                    <CheckCircle className="w-4 h-4" />
                                  </button>
                                  <button className="p-2 bg-indigo-50 text-indigo-500 rounded-xl hover:bg-indigo-100 transition-colors">
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  <button 
                                    onClick={() => handleUpdateOrderStatus(order.id!, 'rejected')}
                                    className="p-2 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-colors"
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              ) : (
                                <div className="w-10 h-10" /> // Placeholder to maintain alignment
                              )}
                              <button 
                                onClick={() => setDeleteConfirm({ type: 'order', id: order.id! })}
                                className="p-2 bg-slate-50 text-slate-400 rounded-xl hover:bg-red-50 hover:text-red-600 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        )) : (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-slate-400 italic">
                              No premium orders found.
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
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-emerald-600">Completed Orders</h1>
                    <p className="text-slate-500">View all successfully processed service requests.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search completed orders..." 
                      value={orderSearchQuery || ''}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-t-4 border-t-emerald-500">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Info</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">User (ID)</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Data</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Result</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredCompletedOrders.length > 0 ? filteredCompletedOrders.map((order, i) => (
                          <tr key={order.id || `completed-${i}`} className="hover:bg-emerald-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900 border-l-4 border-emerald-500 pl-3">
                                {order.serviceTitle}
                              </p>
                              <p className="text-[10px] text-slate-400 pl-4">৳{order.price || 0} • {order.createdAt?.toDate?.()?.toLocaleString()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">{order.userEmail}</p>
                              <p className="text-[10px] text-indigo-600 font-mono font-bold mt-1">ID: {allUsers.find(u => u.uid === order.uid)?.userId || 'N/A'}</p>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-2">
                                {order.data && (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-xs text-slate-600 font-mono relative group max-h-32 overflow-y-auto w-48 md:w-64">
                                    {order.data}
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(order.data || '');
                                      }}
                                      className="absolute top-1 right-1 p-1.5 bg-white border border-slate-200 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity hover:text-indigo-600 hover:border-indigo-200 shadow-sm"
                                      title="Copy Data"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                                {(!order.data && (!order.fileURLs || order.fileURLs.length === 0)) && <span className="text-slate-400">-</span>}
                                {order.fileURLs && order.fileURLs.length > 0 && (
                                  <div className="grid gap-1 mt-2">
                                    {order.fileURLs.map((url, urlIndex) => (
                                      <button
                                        key={`file-completed-${urlIndex}`}
                                        onClick={() => {
                                          const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                          const ext = getExtensionFromUrl(url);
                                          downloadFile(url, `${safeTitle}_user_file_${urlIndex + 1}.${ext}`);
                                        }}
                                        className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 bg-indigo-50 p-1.5 rounded-md border border-indigo-100 w-max"
                                      >
                                        <Download className="w-3 h-3" />
                                        Document {urlIndex + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              {order.resultFile ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold uppercase">File attached</span>
                                  <button 
                                    onClick={() => {
                                      if (order.resultFile?.startsWith('data:')) {
                                        const win = window.open();
                                        if (win) {
                                          const isImage = order.resultFile?.startsWith('data:image/');
                                          win.document.write(`
                                            <html>
                                              <head>
                                                <title>Result Preview - A4</title>
                                                <style>
                                                  @page { size: A4; margin: 0; }
                                                  body { 
                                                    margin: 0; 
                                                    background: #515559; 
                                                    display: flex; 
                                                    flex-direction: column; 
                                                    align-items: center; 
                                                    padding: 40px 0;
                                                    min-height: 100vh;
                                                    font-family: sans-serif;
                                                  }
                                                  .a4-page {
                                                    background: white;
                                                    width: 210mm;
                                                    min-height: 297mm;
                                                    box-shadow: 0 0 20px rgba(0,0,0,0.4);
                                                    display: flex;
                                                    flex-direction: column;
                                                    justify-content: flex-start;
                                                    align-items: center;
                                                    position: relative;
                                                  }
                                                  .content {
                                                    width: 100%;
                                                    display: block;
                                                    border: none;
                                                  }
                                                  iframe.content {
                                                    height: 297mm;
                                                  }
                                                  .toolbar {
                                                    margin-bottom: 20px;
                                                    display: flex;
                                                    gap: 15px;
                                                    position: sticky;
                                                    top: 20px;
                                                    z-index: 100;
                                                  }
                                                  button {
                                                    padding: 8px 16px;
                                                    background: #1a73e8;
                                                    color: white;
                                                    border: none;
                                                    border-radius: 4px;
                                                    cursor: pointer;
                                                    font-weight: bold;
                                                    box-shadow: 0 2px 4px rgba(0,0,0,0.2);
                                                  }
                                                  button:hover { background: #1557b0; }
                                                  @media print {
                                                    body { background: white; padding: 0; }
                                                    .a4-page { box-shadow: none; width: 210mm; height: 297mm; }
                                                    .toolbar { display: none; }
                                                  }
                                                </style>
                                              </head>
                                              <body>
                                                <div class="toolbar">
                                                  <button onclick="window.print()">Print / Download</button>
                                                  <button onclick="window.close()">Close</button>
                                                </div>
                                                <div class="a4-page">
                                                  ${isImage ? `<img src="${order.resultFile}" class="content">` : `<iframe src="${order.resultFile}" class="content"></iframe>`}
                                                </div>
                                              </body>
                                            </html>
                                          `);
                                          win.document.close();
                                        } else {
                                          alert("Popup blocked! Please allow popups for this site.");
                                        }
                                      } else {
                                        const link = document.createElement('a');
                                        link.href = order.resultFile!;
                                        link.target = '_blank';
                                        link.click();
                                      }
                                    }}
                                    className="p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
                                    title="View Result File"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    onClick={() => {
                                      if (!order.resultFile) return;
                                      const ext = getExtensionFromUrl(order.resultFile);
                                      const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                      downloadFile(order.resultFile, `${safeTitle}_${order.id}.${ext}`);
                                    }}
                                    className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                                    title="Download Result File"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : order.successLink ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold uppercase inline-block w-max">Link Available</span>
                                  <a href={order.successLink} target="_blank" rel="noreferrer" className="p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors" title="Open Link">
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                  <button 
                                    onClick={() => {
                                      navigator.clipboard.writeText(order.successLink || '');
                                      alert('Link copied!');
                                    }}
                                    className="p-1.5 bg-slate-600 text-white rounded-lg hover:bg-slate-700 transition-colors"
                                    title="Copy Link"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400 italic">No file</span>
                              )}

                              {order.oneTimeDownload && (
                                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                  {(order.isDownloadExpired || (order.downloadCount || 0) >= 1) ? (
                                    <>
                                      <span className="text-[9px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-bold flex items-center gap-1 border border-rose-200">
                                        <Lock className="w-2.5 h-2.5" /> Expired ({order.downloadCount || 1}/1 বার ডাউনলোড)
                                      </span>
                                      <button 
                                        onClick={() => handleResetDownloadLimit(order.id!)}
                                        className="text-[9px] bg-amber-500 hover:bg-amber-600 text-white px-2 py-0.5 rounded-md font-bold transition-colors shadow-xs"
                                        title="ইউজারের জন্য ডাউনলোড পুনরায় চালু করুন"
                                      >
                                        পুনরায় আনলক
                                      </button>
                                    </>
                                  ) : (
                                    <span className="text-[9px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold flex items-center gap-1 border border-amber-200">
                                      <ShieldCheck className="w-2.5 h-2.5" /> ১ বার লিমিট (অব্যবহৃত)
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-700">
                                COMPLETED
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                               <button 
                                 onClick={() => setForwardOrder(order)}
                                 className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors mr-2"
                                 title="Forward Result"
                               >
                                 <Share2 className="w-4 h-4" />
                               </button>
                               <button 
                                 onClick={() => {
                                    const link = order.successLink || (typeof order.resultFile === 'string' && !order.resultFile.startsWith('data:') ? order.resultFile : '');
                                    if (link) {
                                        navigator.clipboard.writeText(link);
                                        alert('Link copied!');
                                    } else {
                                        alert('No link available to copy.');
                                    }
                                 }}
                                 className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors mr-2"
                                 title="Copy Result Link"
                               >
                                 <Copy className="w-4 h-4" />
                               </button>
                              <button 
                                onClick={() => setDeleteConfirm({ type: 'order', id: order.id! })}
                                className="p-1.5 bg-slate-50 text-slate-400 rounded-lg hover:bg-red-50 hover:text-red-600 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        )) : (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-slate-400 italic">
                              No completed orders found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'rejected-orders' && (
              <div className="space-y-8 animate-in fade-in duration-500">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-red-600">Rejected Order Management</h1>
                    <p className="text-slate-500">Review and manage rejected service requests.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search rejected orders..." 
                      value={orderSearchQuery || ''}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-red-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-t-4 border-t-red-500">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Order Info</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">User (ID)</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Data</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Rejection Note</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRejectedOrders.length > 0 ? filteredRejectedOrders.map((order, i) => (
                          <tr key={order.id || `rejected-${i}`} className="hover:bg-red-50/30 transition-colors">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-slate-900 border-l-4 border-red-500 pl-3">
                                {order.serviceTitle}
                              </p>
                              <p className="text-[10px] text-slate-400 pl-4">৳{order.price || 0} • {order.createdAt?.toDate?.()?.toLocaleString()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">{order.userEmail}</p>
                              <p className="text-[10px] text-indigo-600 font-mono font-bold mt-1">ID: {allUsers.find(u => u.uid === order.uid)?.userId || 'N/A'}</p>
                            </td>
                            <td className="px-6 py-4">
                              <div className="space-y-2">
                                {order.data && (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-xs text-slate-600 font-mono relative group max-h-32 overflow-y-auto w-64 md:w-80">
                                    {order.data}
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(order.data || '');
                                      }}
                                      className="absolute top-1 right-1 p-1.5 bg-white border border-slate-200 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity hover:text-indigo-600 hover:border-indigo-200 shadow-sm"
                                      title="Copy Data"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                                {(!order.data && (!order.fileURLs || order.fileURLs.length === 0)) && '-'}
                                {order.fileURLs && order.fileURLs.length > 0 && (
                                  <div className="grid gap-1 mt-2">
                                    {order.fileURLs.map((url, urlIndex) => (
                                      <button
                                        key={`file-rejected-${urlIndex}`}
                                        onClick={() => {
                                          const safeTitle = order.serviceTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                          const ext = getExtensionFromUrl(url);
                                          downloadFile(url, `${safeTitle}_user_file_${urlIndex + 1}.${ext}`);
                                        }}
                                        className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 bg-indigo-50 p-1.5 rounded-md border border-indigo-100 w-max"
                                      >
                                        <Download className="w-3 h-3" />
                                        Document {urlIndex + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="text-xs text-red-600 bg-red-50 p-2 rounded-lg border border-red-100 max-w-[200px]">
                                {order.adminNote || (isPremium(order) ? 'No specific reason provided by api call' : 'No reason provided')}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={async () => {
                                    if(confirm('Restore this order to Processing status?')) {
                                      await updateOrderStatus(order.id!, 'processing', 'Restored from rejected orders');
                                    }
                                  }}
                                  className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
                                  title="Restore to Processing"
                                >
                                  <Zap className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => setCompletingOrder(order)}
                                  className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 transition-colors"
                                  title="Complete Order"
                                >
                                  <CheckCircle className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => {
                                    const newData = prompt("Edit order data:", order.data);
                                    if (newData !== null) {
                                      updateOrderStatus(order.id!, order.status, order.adminNote || '', newData);
                                    }
                                  }}
                                  className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors"
                                  title="Edit Data"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button 
                                  onClick={() => setDeleteConfirm({ type: 'order', id: order.id! })}
                                  className="p-1.5 bg-slate-50 text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                                  title="Delete Permanent"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                                <button 
                                   onClick={() => {
                                     const textToCopy = `Order: ${order.serviceTitle}
Data: ${order.data || "N/A"}`;
                                     navigator.clipboard.writeText(textToCopy).then(() => {
                                       alert("Order details copied to clipboard!");
                                     }).catch(err => {
                                       console.error("Failed to copy: ", err);
                                     });
                                   }}
                                   className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
                                   title="Copy Order Data"
                                 >
                                   <Copy className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )) : (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-slate-400 italic">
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

            {activeTab === 'premium-stats' && (
              <div className="space-y-8 animate-in fade-in duration-500">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-indigo-600">Premium Stats</h1>
                    <p className="text-slate-500">Track and manage premium membership status.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    {/* Premium Search */}
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input 
                        type="text" 
                        placeholder="Search by ID or Email..." 
                        value={premiumSearchQuery}
                        onChange={(e) => setPremiumSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 transition-all shadow-sm"
                      />
                    </div>
                    
                    <div className="bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                        <Crown className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold text-slate-400 leading-none">Total Premium</p>
                        <p className="text-lg font-black text-slate-900">{allUsers.filter(u => u.isPremium).length}</p>
                      </div>
                    </div>
                    <div className="bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-50 text-slate-400 flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold text-slate-400 leading-none">Regular Users</p>
                        <p className="text-lg font-black text-slate-900">{allUsers.filter(u => !u.isPremium).length}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Premium Users Table */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-t-4 border-t-indigo-500">
                    <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="font-bold text-sm text-indigo-600 flex items-center gap-2">
                        <Crown className="w-4 h-4" />
                        Premium Users ({filteredPremiumUsers.length})
                      </h3>
                    </div>
                    <div className="max-h-[500px] overflow-y-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-slate-50 sticky top-0 z-10">
                          <tr>
                            <th className="px-4 py-3 text-[10px] font-bold uppercase text-slate-400">User Details</th>
                            <th className="px-4 py-3 text-[10px] font-bold uppercase text-slate-400 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredPremiumUsers.length > 0 ? (
                            filteredPremiumUsers.map((u, i) => (
                              <tr key={u.uid || `premium-${i}`} className="hover:bg-slate-50 transition-colors">
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-3">
                                    <img src={u.photoURL} alt="" className="w-8 h-8 rounded-full border border-slate-200" referrerPolicy="no-referrer" />
                                    <div>
                                      <p className="text-xs font-bold text-slate-800">{u.displayName}</p>
                                      <p className="text-[10px] text-slate-400">{u.email}</p>
                                      {u.userId && (
                                        <p className="text-[9px] font-mono font-bold text-indigo-600 mt-0.5">ID: {u.userId}</p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button 
                                    onClick={() => {
                                      if(confirm(`Remove premium status from ${u.displayName}?`)) {
                                        updateUser(u.uid, { isPremium: false });
                                      }
                                    }}
                                    className="text-[10px] font-bold text-rose-500 hover:text-rose-600 bg-rose-50 px-2 py-1 rounded-lg"
                                  >
                                    Downgrade
                                  </button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={2} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                                {premiumSearchQuery ? 'No matching premium users.' : 'No premium users found.'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Regular Users Table (Candidates) */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-t-4 border-t-slate-300">
                    <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="font-bold text-sm text-slate-600 flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        Regular Users ({filteredRegularUsers.length})
                      </h3>
                    </div>
                    <div className="max-h-[500px] overflow-y-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-slate-50 sticky top-0 z-10">
                          <tr>
                            <th className="px-4 py-3 text-[10px] font-bold uppercase text-slate-400">User Details</th>
                            <th className="px-4 py-3 text-[10px] font-bold uppercase text-slate-400 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredRegularUsers.length > 0 ? (
                            filteredRegularUsers.map((u, i) => (
                              <tr key={u.uid || `user-candidate-${i}`} className="hover:bg-slate-50 transition-colors">
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-3">
                                    <img src={u.photoURL} alt="" className="w-8 h-8 rounded-full border border-slate-200" referrerPolicy="no-referrer" />
                                    <div>
                                      <p className="text-xs font-bold text-slate-800">{u.displayName}</p>
                                      <p className="text-[10px] text-slate-400">{u.email}</p>
                                      {u.userId && (
                                        <p className="text-[9px] font-mono font-bold text-indigo-600 mt-0.5">ID: {u.userId}</p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button 
                                    onClick={() => {
                                      if(confirm(`Upgrade ${u.displayName} to Premium for free?`)) {
                                        updateUser(u.uid, { isPremium: true });
                                      }
                                    }}
                                    className="text-[10px] font-bold text-indigo-500 hover:text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg"
                                  >
                                    Upgrade
                                  </button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={2} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                                {premiumSearchQuery ? 'No matching regular users.' : 'No users to display.'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'users' && (
              <div className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-3">
                      <h1 className="text-2xl font-bold tracking-tight">User Management</h1>
                      <button 
                        onClick={async () => {
                          const usersWithoutId = allUsers.filter(u => !isAdminAccount(u) && !u.userId);
                          if (usersWithoutId.length === 0) {
                            alert('All users already have a UserID.');
                            return;
                          }
                          if (confirm(`Found ${usersWithoutId.length} users without UserID. Generate IDs for them?`)) {
                            let count = 0;
                            for (const u of usersWithoutId) {
                              const shortId = Math.floor(100000 + Math.random() * 900000).toString();
                              await updateUser(u.uid, { userId: shortId });
                              count++;
                            }
                            alert(`Successfully generated IDs for ${count} users.`);
                          }
                        }}
                        className="px-3 py-1 bg-indigo-100 text-indigo-600 rounded-lg text-xs font-bold hover:bg-indigo-200 transition-all flex items-center gap-1.5"
                      >
                        <Fingerprint className="w-3.5 h-3.5" />
                        Fix Missing IDs
                      </button>
                    </div>
                    <p className="text-slate-500">Manage user balances, roles, and status.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search users..." 
                      value={userSearchQuery || ''}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:bg-slate-100 transition-colors group">
                            <div className="flex items-center gap-1">
                              Admin?
                            </div>
                          </th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-indigo-600 transition-colors group">
                            <div className="flex items-center gap-1.5">
                              User
                            </div>
                          </th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500">User Info</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">UserID</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">WhatsApp / Password</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">Balance</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">ইউজার লগইন</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 text-right font-bangla whitespace-nowrap">Joined At / জয়েনিং সময়</th>
                          <th className="px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredUsers.map((u, i) => (
                          <tr key={u.uid || `full-user-${i}`} className="hover:bg-slate-50 transition-colors">
                            <td className="px-3 py-3">
                              <button 
                                onClick={() => {
                                  const currentRole = (u.role || '').toLowerCase();
                                  const nextRole = currentRole === 'sub-admin' ? 'user' : 'sub-admin';
                                  if (confirm(`Do you want to change ${u.displayName || u.email}'s role to ${nextRole.toUpperCase()}?`)) {
                                    updateUser(u.uid, { role: nextRole });
                                  }
                                }}
                                className={cn(
                                  "w-8 h-8 rounded-lg flex items-center justify-center transition-all",
                                  u.role === 'admin' ? "bg-purple-600 text-white shadow-lg shadow-purple-200" : 
                                  u.role === 'sub-admin' ? "bg-blue-600 text-white shadow-lg shadow-blue-200" :
                                  "bg-slate-100 text-slate-400 hover:bg-slate-200"
                                )}
                                title={u.role === 'admin' ? "Admin (Click to set User)" : u.role === 'sub-admin' ? "Sub-Admin (Click to set Admin)" : "Promote to Sub-Admin"}
                              >
                                {u.role === 'admin' ? (
                                  <ShieldCheck className="w-4 h-4 animate-pulse" />
                                ) : u.role === 'sub-admin' ? (
                                  <ShieldAlert className="w-4 h-4" />
                                ) : (
                                  <User className="w-4 h-4" />
                                )}
                              </button>
                            </td>
                            <td className="px-3 py-3">
                              <div 
                                className="flex items-center gap-2 cursor-pointer group/infohover"
                                onClick={() => setViewingUser(u)}
                              >
                                <img src={u.photoURL} alt="" className="w-8 h-8 rounded-full border border-white shadow-sm group-hover/infohover:border-indigo-400 transition-all" referrerPolicy="no-referrer" />
                              </div>
                            </td>
                            <td className="px-3 py-3 text-xs">
                                <p className="font-bold text-slate-900 line-clamp-1 group-hover/infohover:text-indigo-600 transition-colors">{u.displayName || 'Unknown User'}</p>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="text-[10px] text-slate-500 font-mono italic">{u.email}</p>
                                  {u.isEmailVerified && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200" title="Email Verified">
                                      ✓ ভেরিফাইড
                                    </span>
                                  )}
                                </div>
                            </td>
                            <td className="px-3 py-3">
                              <span className="text-xs font-mono text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 whitespace-nowrap">{u.userId || 'N/A'}</span>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-xs font-bold text-slate-700 whitespace-nowrap">{u.whatsapp || 'No Number'}</span>
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 rounded">{u.password || 'N/A'}</span>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              {u.role === 'admin' ? (
                                <span className="text-slate-400 font-mono text-xs">-</span>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-bold text-emerald-600 whitespace-nowrap">৳{u.balance.toLocaleString()}</span>
                                  <button 
                                    onClick={() => {
                                      setNewBalanceValue(u.balance.toString());
                                      setBalancePrompt({ uid: u.uid, currentBalance: u.balance });
                                    }}
                                    className="p-0.5 bg-slate-100 text-slate-600 rounded hover:bg-slate-200 transition-colors"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {u.role === 'admin' ? (
                                <span className="text-slate-400 font-mono text-xs">-</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirm(`Do you want to log in as user ${u.displayName || u.email}?`)) {
                                      localStorage.setItem('demo_session', JSON.stringify({ user: u, profile: u }));
                                      setIsAdminViewingUserPanel(true);
                                      window.location.reload();
                                    }
                                  }}
                                  className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-600 text-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all shadow-sm border border-indigo-200 flex items-center gap-1 cursor-pointer"
                                  title="Login to this user panel directly"
                                >
                                  <LogIn className="w-3.5 h-3.5" />
                                  <span>প্যানেলে ঢুকুন</span>
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              {(() => {
                                if (!u.createdAt) {
                                  return <span className="text-[10px] text-slate-400 font-medium">Unknown</span>;
                                }
                                const dateVal = u.createdAt.toDate ? u.createdAt.toDate() : new Date(u.createdAt);
                                const dateStrEn = dateVal.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                                const timeStrEn = dateVal.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
                                
                                return (
                                  <div className="flex flex-col items-end">
                                    <span className="text-[11px] font-semibold text-slate-700">{dateStrEn}</span>
                                    <span className="text-[9px] text-slate-500 font-mono">{timeStrEn}</span>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-6 py-4 text-right space-x-1">
                              {u.email === 'secure.node.admin@gmail.com' ? (
                                <span className="text-slate-400 font-mono">-</span>
                              ) : (
                                <>
                                  <button 
                                    onClick={() => setNotificationModalOpen(u)}
                                    className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-transparent hover:border-emerald-100 font-bold text-[10px]"
                                  >
                                    Notify
                                  </button>
                                  <button 
                                    onClick={() => handleBlockUser(u.uid, (u as any).isBlocked)}
                                    className={cn("p-1.5 rounded-lg transition-colors border border-transparent font-bold text-[10px]", (u as any).isBlocked ? "text-emerald-600 hover:bg-emerald-50 hover:border-emerald-100" : "text-orange-600 hover:bg-orange-50 hover:border-orange-100")}
                                  >
                                    {(u as any).isBlocked ? 'Unblock' : 'Block'}
                                  </button>
                                  <button 
                                    onClick={() => setDeleteConfirm({ type: 'user', id: u.uid })}
                                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-transparent hover:border-red-100 font-bold text-[10px]"
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Individual User Detail Modal */}
                {viewingUser && (
                  <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.9, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200"
                    >
                      <div className="relative h-32 bg-gradient-to-br from-indigo-600 via-indigo-500 to-purple-600">
                        <button 
                          onClick={() => setViewingUser(null)}
                          className="absolute top-6 right-6 p-2 bg-white/20 hover:bg-white/40 text-white rounded-full transition-all backdrop-blur-md border border-white/30"
                        >
                          <X className="w-5 h-5" />
                        </button>
                        <div className="absolute -bottom-14 left-8 p-1.5 bg-white rounded-3xl shadow-2xl border border-slate-100">
                          <img 
                            src={viewingUser.photoURL} 
                            className="w-28 h-28 rounded-2xl object-cover ring-4 ring-indigo-50" 
                            alt="" 
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      </div>

                      <div className="pt-20 pb-10 px-10">
                        <div className="flex items-start justify-between mb-8">
                          <div>
                            <h2 className="text-3xl font-black text-slate-900 tracking-tight">{viewingUser.displayName || 'Unnamed User'}</h2>
                            <p className="text-slate-500 text-sm font-medium mt-1">{viewingUser.email}</p>
                          </div>
                          <div className={cn(
                            "px-4 py-1.5 rounded-2xl text-[10px] font-black uppercase tracking-widest border",
                            viewingUser.role === 'admin' ? "bg-purple-100 text-purple-600 border-purple-200" : "bg-indigo-50 text-indigo-600 border-indigo-100"
                          )}>
                            {viewingUser.role}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="p-5 bg-slate-50 rounded-3xl border border-slate-100 hover:bg-white hover:border-indigo-100 transition-all group/card">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2 group-hover/card:text-indigo-400 transition-colors">User ID</p>
                            <p className="text-indigo-600 font-mono font-black text-lg tracking-tight">#{viewingUser.userId || 'N/A'}</p>
                          </div>
                          <div className="p-5 bg-emerald-50/30 rounded-3xl border border-emerald-100/50 hover:bg-white hover:border-emerald-200 transition-all group/card">
                            <p className="text-[10px] font-black text-emerald-400 uppercase tracking-[0.2em] mb-2 group-hover/card:text-emerald-500 transition-colors">Balance</p>
                            <p className="text-emerald-600 font-black text-2xl tracking-tighter">৳{viewingUser.balance.toLocaleString()}</p>
                          </div>
                          <div className="p-5 bg-slate-50 rounded-3xl border border-slate-100 hover:bg-white hover:border-indigo-100 transition-all group/card">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2 group-hover/card:text-indigo-400 transition-colors">WhatsApp</p>
                            <p className="text-slate-700 font-black tracking-tight">{viewingUser.whatsapp || 'N/A'}</p>
                          </div>
                          <div className="p-5 bg-slate-50 rounded-3xl border border-slate-100 hover:bg-white hover:border-indigo-100 transition-all group/card">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2 group-hover/card:text-indigo-400 transition-colors">Password</p>
                            <p className="text-indigo-600 font-mono font-black tracking-tight">{viewingUser.password || 'N/A'}</p>
                          </div>
                        </div>

                        {viewingUser.apiKey && (
                          <div className="mt-6 p-6 bg-slate-900 rounded-[2rem] border border-slate-800 shadow-xl overflow-hidden relative group/api">
                            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover/api:opacity-20 transition-opacity">
                              <Zap className="w-12 h-12 text-indigo-400" />
                            </div>
                            <p className="text-[10px] font-black text-indigo-400/60 uppercase tracking-[0.2em] mb-3">Integrator API Key</p>
                            <code className="text-xs text-indigo-100 break-all font-mono line-clamp-2">
                              {viewingUser.apiKey}
                            </code>
                          </div>
                        )}

                        <div className="mt-10 flex gap-4">
                          <button 
                            onClick={() => {
                              const amount = prompt("Enter amount to add (৳):");
                              if (amount && !isNaN(parseFloat(amount))) {
                                updateUserBalance(viewingUser.uid, viewingUser.balance + parseFloat(amount));
                                setViewingUser(prev => prev ? {...prev, balance: prev.balance + parseFloat(amount)} : null);
                              }
                            }}
                            className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-black shadow-xl shadow-indigo-100 hover:bg-indigo-700 hover:-translate-y-0.5 transition-all flex items-center justify-center gap-3 active:scale-95"
                          >
                            <Plus className="w-5 h-5" />
                            Add Balance
                          </button>
                          <button 
                            onClick={() => setViewingUser(null)}
                            className="flex-1 py-4 bg-slate-100 text-slate-600 rounded-2xl font-black hover:bg-slate-200 transition-all active:scale-95"
                          >
                            Close Profile
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'user-approvals' && (
              <div className="space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2 font-bangla">
                      <UserCheck className="w-7 h-7 text-indigo-600" />
                      ইউজার অ্যাপ্রুভ (User Approvals)
                    </h1>
                    <p className="text-sm text-slate-500 mt-0.5 font-bangla">
                      নতুন রেজিস্টার হওয়া গ্রাহকদের একাউন্ট পর্যালোচনা ও অনুমোদন করুন। অ্যাপ্রুভ করার সাথে সাথে গ্রাহকের হোয়াটসঅ্যাপে অ্যাক্টিভেশন মেসেজ পাঠানো হবে।
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowBlacklistModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-colors shadow-sm active:scale-95"
                    >
                      <Ban className="w-4 h-4 text-rose-600" />
                      <span>ব্লকলিস্ট ও প্রশাসন ফিল্টার ({premiumSettingsForm.blacklistedNumbers?.length || 0})</span>
                    </button>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                      পেন্ডিং একাউন্ট: {pendingApprovalsCount} জন
                    </span>
                  </div>
                </div>

                {/* Filters & Search */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <button
                      onClick={() => setApprovalStatusFilter('pending')}
                      className={cn(
                        "px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2",
                        approvalStatusFilter === 'pending'
                          ? "bg-amber-500 text-white shadow-md shadow-amber-200"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      )}
                    >
                      <span>পেন্ডিং রিকোয়েস্ট</span>
                      <span className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px]",
                        approvalStatusFilter === 'pending' ? "bg-amber-600 text-white" : "bg-slate-200 text-slate-700"
                      )}>
                        {pendingApprovalsCount}
                      </span>
                    </button>
                    <button
                      onClick={() => setApprovalStatusFilter('approved')}
                      className={cn(
                        "px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2",
                        approvalStatusFilter === 'approved'
                          ? "bg-emerald-600 text-white shadow-md shadow-emerald-200"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      )}
                    >
                      <span>অনুমোদিত (Approved)</span>
                      <span className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px]",
                        approvalStatusFilter === 'approved' ? "bg-emerald-700 text-white" : "bg-slate-200 text-slate-700"
                      )}>
                        {allUsers.filter(u => u.role === 'user' && u.isApproved === true).length}
                      </span>
                    </button>
                    <button
                      onClick={() => setApprovalStatusFilter('all')}
                      className={cn(
                        "px-4 py-2 rounded-xl text-xs font-bold transition-all",
                        approvalStatusFilter === 'all'
                          ? "bg-indigo-600 text-white shadow-md shadow-indigo-200"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      )}
                    >
                      সকল ({allUsers.filter(u => u.role === 'user').length})
                    </button>
                  </div>

                  <div className="relative w-full md:w-80">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="নাম, ইমেইল, আইডি বা হোয়াটসঅ্যাপ দিয়ে খুঁজুন..."
                      value={approvalSearchQuery}
                      onChange={(e) => setApprovalSearchQuery(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Table */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                  {/* Top Horizontal Scroll Helper Bar */}
                  <div className="flex flex-wrap items-center justify-between px-4 py-2.5 bg-gradient-to-r from-slate-50 via-indigo-50/40 to-slate-50 border-b border-slate-200 text-xs">
                    <div className="flex items-center gap-2 text-slate-700 font-medium">
                      <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-600"></span>
                      </span>
                      <ArrowRightLeft className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>সবগুলো কলাম ও অ্যাকশন বাটন দেখতে নিচের স্ক্রোলবার টানুন অথবা পাশের বাটনে ক্লিক করুন</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => scrollApprovalTable('left')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Left (বামে স্ক্রোল করুন)"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>বামে যান</span>
                      </button>
                      <button
                        onClick={() => scrollApprovalTable('right')}
                        className="px-3 py-1.5 bg-indigo-600 text-white hover:bg-indigo-700 rounded-xl transition-all shadow-md shadow-indigo-500/20 active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Right (ডানে স্ক্রোল করুন - অ্যাকশন দেখতে)"
                      >
                        <span>ডানে যান (অ্যাকশন)</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>

                      <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

                      <button
                        onClick={() => scrollVertical('up')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Up (উপরে স্ক্রোল করুন)"
                      >
                        <ChevronUp className="w-4 h-4" />
                        <span>উপরে যান</span>
                      </button>
                      <button
                        onClick={() => scrollVertical('down')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Down (নিচে স্ক্রোল করুন)"
                      >
                        <span>নিচে যান</span>
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Horizontal Scrollable Table Wrapper */}
                  <div 
                    ref={approvalTableRef}
                    className="overflow-x-auto scroll-smooth pb-2 [scrollbar-width:auto] [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-indigo-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-indigo-500"
                  >
                    <table className="w-full min-w-[1250px] text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">ইউজার তথ্য</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">ইউজার আইডি</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">হোয়াটসঅ্যাপ নম্বর</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">ডিভাইস ও আইপি তথ্য</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">পাসওয়ার্ড</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">রেজিঃ/অ্যাপ্রুভ তারিখ</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">স্ট্যাটাস</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right sticky right-0 bg-slate-50/95 backdrop-blur-sm shadow-[-8px_0_12px_rgba(0,0,0,0.06)] z-20">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredApprovalUsers.length > 0 ? (
                          filteredApprovalUsers.map((u, i) => {
                            const isPending = u.isApproved !== true;
                            let userPhone = (u.whatsapp || '').trim().replace(/\D/g, '');
                            if (userPhone.length === 11 && userPhone.startsWith('0')) {
                              userPhone = '88' + userPhone;
                            }
                            const isSuspicious = u.isSuspiciousGovt || false;
                            const isBlacklisted = (premiumSettingsForm.blacklistedNumbers || []).some(b => {
                              const cleanB = (b || '').replace(/\D/g, '');
                              return cleanB && (userPhone.includes(cleanB) || (u.whatsapp || '').includes(cleanB));
                            });
                            return (
                              <tr key={u.uid || `approval-user-${i}`} className={cn(
                                "hover:bg-slate-50/80 transition-colors",
                                isSuspicious && "bg-rose-50/40 border-l-4 border-rose-500",
                                isPending && !isSuspicious && "bg-amber-50/20"
                              )}>
                                <td className="px-6 py-4">
                                  <div className="flex items-center gap-3">
                                    <img
                                      src={u.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.displayName || 'User')}&background=random`}
                                      alt=""
                                      className="w-10 h-10 rounded-full border border-slate-200 object-cover"
                                      referrerPolicy="no-referrer"
                                    />
                                    <div>
                                      <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                        {u.displayName || 'Unknown User'}
                                        {isSuspicious && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-300">
                                            <AlertTriangle className="w-2.5 h-2.5 text-rose-600" /> সন্দেহজনক
                                          </span>
                                        )}
                                        {isBlacklisted && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-900 text-rose-400">
                                            ব্লকলিস্টেড
                                          </span>
                                        )}
                                      </p>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="text-xs text-slate-500 font-mono">{u.email}</p>
                                        {u.isEmailVerified && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200" title="Email Verified">
                                            ✓ ভেরিফাইড
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                  <span className="text-xs font-mono font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5">
                                    {u.userId || 'N/A'}
                                    {u.userId && (
                                      <button
                                        onClick={() => {
                                          navigator.clipboard.writeText(u.userId || '');
                                          setShowSuccess(true);
                                          setSuccessMessage({ title: 'Copied', message: 'User ID copied to clipboard' });
                                        }}
                                        className="text-indigo-400 hover:text-indigo-600"
                                        title="Copy User ID"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                    )}
                                  </span>
                                </td>
                                <td className="px-6 py-4">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-semibold text-slate-800 font-mono">{u.whatsapp || 'No Number'}</span>
                                    {u.isWhatsAppVerified && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200" title="WhatsApp Verified">
                                        ✓ ভেরিফাইড
                                      </span>
                                    )}
                                    {userPhone && (
                                      <a
                                        href={`https://wa.me/${userPhone}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="p-1 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                                        title="Chat on WhatsApp"
                                      >
                                        <MessageSquare className="w-3.5 h-3.5" />
                                      </a>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                  <div className="text-xs space-y-0.5">
                                    <div className="flex items-center gap-1 text-slate-700 font-medium">
                                      <Smartphone className="w-3 h-3 text-slate-400" />
                                      <span>{u.registrationDevice || 'ব্রাউজার তথ্য নেই'}</span>
                                    </div>
                                    <div className="flex items-center gap-1 text-[11px] text-slate-500 font-mono">
                                      <Globe className="w-3 h-3 text-slate-400" />
                                      <span>IP: {u.registrationIp || 'লগ নেই'}</span>
                                    </div>
                                    {u.suspiciousReason && (
                                      <p className="text-[10px] text-rose-600 font-semibold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 inline-block">
                                        {u.suspiciousReason}
                                      </p>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                  <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                                    {u.password || 'N/A'}
                                  </span>
                                </td>
                                <td className="px-6 py-4">
                                  {(() => {
                                    const createdDate = u.createdAt ? (u.createdAt.toDate ? u.createdAt.toDate() : new Date(u.createdAt)) : null;
                                    const approvedDate = u.approvedAt ? (u.approvedAt.toDate ? u.approvedAt.toDate() : new Date(u.approvedAt)) : null;

                                    if (!createdDate && !approvedDate) {
                                      return <span className="text-xs text-slate-400">N/A</span>;
                                    }
                                    const dateVal = u.createdAt.toDate ? u.createdAt.toDate() : new Date(u.createdAt);
                                    const daysInBengali = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
                                    const dayNameBn = daysInBengali[dateVal.getDay()];
                                    const dateStr = dateVal.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                                    const timeStr = dateVal.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

                                    return (
                                      <div className="text-xs">
                                        <div className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md inline-block mb-0.5">
                                          {dayNameBn}
                                        </div>
                                        <p className="font-medium text-slate-700">{dateStr}</p>
                                        <p className="text-[10px] text-slate-400 font-mono">{timeStr}</p>
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="px-6 py-4">
                                  {isPending ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 border border-amber-200">
                                      <Clock className="w-3 h-3 animate-spin" />
                                      পেন্ডিং অনুমোদন
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                      <CheckCircle className="w-3 h-3" />
                                      অনুমোদিত
                                    </span>
                                  )}
                                </td>
                                <td className="px-6 py-4 text-right sticky right-0 bg-white/95 group-hover:bg-slate-50/95 backdrop-blur-sm shadow-[-8px_0_12px_rgba(0,0,0,0.06)] z-10">
                                  <div className="flex items-center justify-end gap-2">
                                    {isPending ? (
                                      <button
                                        onClick={() => handleApproveUser(u)}
                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-500/20 flex items-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                                        title="এপ্রুভ করুন এবং গ্রাহকের হোয়াটসঅ্যাপে মেসেজ পাঠান"
                                      >
                                        <CheckCircle className="w-3.5 h-3.5" />
                                        <span>এপ্রুভ করুন</span>
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => {
                                          let raw = (u.whatsapp || '').trim().replace(/\D/g, '');
                                          if (raw.length === 11 && raw.startsWith('0')) raw = '88' + raw;
                                          const customNote = (globalSettings?.approvalCustomMessage || '').trim();
                                          const msg = `অভিনন্দন! আপনার অ্যাকাউন্ট কনফার্ম ও অ্যাপ্রুভ করা হয়েছে।\n\nইউজার আইডি: ${u.userId || 'N/A'}\nইমেইল: ${u.email}\n\nলগইন লিংক:\nhttps://all-services-roan.vercel.app/${customNote ? `\n\n${customNote}` : ''}`;
                                          if (raw) window.open(`https://wa.me/${raw}?text=${encodeURIComponent(msg)}`, '_blank');
                                        }}
                                        className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                        title="মেসেজ পাঠান ও সার্ভিসের স্ট্যাটাস দেখুন"
                                      >
                                        <MessageSquare className="w-3 h-3" />
                                        <span>মেসেজ পাঠান</span>
                                      </button>
                                    )}

                                    <button
                                      onClick={() => handleAddBlacklist(u.whatsapp)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                      title="এই নম্বরটি সরাসরি ব্লকলিস্টে যুক্ত করুন"
                                    >
                                      <Ban className="w-4 h-4" />
                                    </button>

                                    <button
                                      onClick={() => setDeleteConfirm({ type: 'user', id: u.uid })}
                                      className="p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                                      title="ডিলিট / বাতিল করুন"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={8} className="px-6 py-12 text-center text-slate-400">
                              <div className="flex flex-col items-center justify-center space-y-2">
                                <UserCheck className="w-10 h-10 text-slate-300" />
                                <p className="text-sm font-semibold text-slate-600">
                                  {approvalStatusFilter === 'pending'
                                    ? 'বর্তমানে কোনো পেন্ডিং ইউজার রিকোয়েস্ট নেই!'
                                    : 'কোনো ব্যবহারকারী পাওয়া যায়নি।'}
                                </p>
                                <p className="text-xs text-slate-400">
                                  {approvalStatusFilter === 'pending'
                                    ? 'নতুন কোনো ইউজার রেজিস্টার করলে তা স্বয়ংক্রিয়ভাবে এখানে চলে আসবে।'
                                    : 'অনুসন্ধানের মানদণ্ড পরিবর্তন করে আবার চেষ্টা করুন।'}
                                </p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Bottom Horizontal & Vertical Scroll Controls */}
                  <div className="flex flex-wrap items-center justify-between px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 gap-2">
                    <span className="font-medium text-slate-500">
                      মোট ইউজার: {filteredApprovalUsers.length} জন • সম্পূর্ণ তথ্য দেখতে ডানে-বামে বা উপরে-নিচে স্ক্রোল করুন
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => scrollApprovalTable('left')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Left"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>বামে</span>
                      </button>
                      <button
                        onClick={() => scrollApprovalTable('right')}
                        className="px-2.5 py-1 bg-indigo-600 text-white hover:bg-indigo-700 rounded-lg shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Right"
                      >
                        <span>ডানে</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <div className="h-4 w-px bg-slate-300 mx-0.5" />
                      <button
                        onClick={() => scrollVertical('up')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Up (উপরে যান)"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>উপরে</span>
                      </button>
                      <button
                        onClick={() => scrollVertical('down')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Down (নিচে যান)"
                      >
                        <span>নিচে</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                

                {/* Blacklist Management Modal */}
                <AnimatePresence>
                  {showBlacklistModal && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setShowBlacklistModal(false)}
                        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
                      />
                      <motion.div 
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        className="relative w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
                      >
                        <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-rose-50/50">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-rose-100 rounded-xl flex items-center justify-center">
                              <ShieldAlert className="w-5 h-5 text-rose-600" />
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-slate-900 font-bangla">ব্লকলিস্ট ও প্রশাসন সিকিউরিটি ফিল্টার</h3>
                              <p className="text-xs text-slate-500 font-bangla">প্রশাসনের নম্বর ও অবাঞ্ছিত ব্যক্তিদের স্বয়ংক্রিয়ভাবে ব্লক করুন</p>
                            </div>
                          </div>
                          <button 
                            onClick={() => setShowBlacklistModal(false)}
                            className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-600 shadow-sm"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
                          {/* Govt CUG Auto-Block Toggle */}
                          <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200 flex items-start justify-between gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <ShieldCheck className="w-4 h-4 text-amber-700" />
                                <h4 className="text-sm font-bold text-slate-900 font-bangla">অফিশিয়াল প্রশাসন/পুলিশ CUG কোড স্বয়ংক্রিয় ব্লক</h4>
                              </div>
                              <p className="text-xs text-slate-600 font-bangla leading-relaxed">
                                পুলিশ (০১৩২০, ০১৩২১, ০১৭১৩৩৭-৩৯, ০১৭১৩৩৬), র‍্যাব (০১৭৭৭৭), বিজিবি/সেনাবাহিনী (০১৭৬৯, ০১৭৬৭, ০১৭৬৮), ও মন্ত্রণালয়/সরকারি টেলিটক (০১৫৫০, ০১৫৫২, ০১৫৫৩, ০১৫৫৪) ইত্যাদি সকল প্রশাসনিক সিরিজ দিয়ে রেজিস্ট্রেশন সম্পূর্ণ নিষিদ্ধ থাকবে।
                              </p>
                            </div>
                            <button
                              onClick={async () => {
                                const newVal = !premiumSettingsForm.blockGovtSeries;
                                setPremiumSettingsForm(prev => ({ ...prev, blockGovtSeries: newVal }));
                                await updateGlobalSettings({ blockGovtSeries: newVal });
                              }}
                              className={cn(
                                "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                                premiumSettingsForm.blockGovtSeries !== false ? "bg-emerald-600" : "bg-slate-300"
                              )}
                            >
                              <span
                                className={cn(
                                  "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                                  premiumSettingsForm.blockGovtSeries !== false ? "translate-x-5" : "translate-x-0"
                                )}
                              />
                            </button>
                          </div>

                          {/* Add Custom Blacklist Number */}
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider font-bangla">
                              নতুন সন্দেহজনক / নিষিদ্ধ নম্বর যুক্ত করুন
                            </label>
                            <div className="flex gap-2">
                              <div className="relative flex-1">
                                <Ban className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  placeholder="নম্বর লিখুন (যেমন: 017xxxxxxxx বা 013xxxxxxxx)"
                                  value={newBlacklistInput}
                                  onChange={(e) => setNewBlacklistInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddBlacklist();
                                    }
                                  }}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500 font-mono"
                                />
                              </div>
                              <button
                                onClick={() => handleAddBlacklist()}
                                className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-rose-500/20 active:scale-95 flex items-center gap-1.5"
                              >
                                <Plus className="w-4 h-4" />
                                <span>ব্লকলিস্টে যোগ করুন</span>
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-500 font-bangla">
                              যেকোনো নম্বর এখানে যোগ করলে ঐ নম্বর দিয়ে কেউ রেজিস্ট্রেশন বা লগইন করতে পারবে না।
                            </p>
                          </div>

                          {/* Blacklisted Numbers List */}
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider font-bangla">
                                বর্তমানে ব্লকলিস্টে থাকা নম্বরসমূহ ({premiumSettingsForm.blacklistedNumbers?.length || 0})
                              </h4>
                            </div>

                            {(!premiumSettingsForm.blacklistedNumbers || premiumSettingsForm.blacklistedNumbers.length === 0) ? (
                              <div className="p-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-center">
                                <p className="text-xs text-slate-500 font-bangla">কোনো কাস্টম ব্লকলিস্টেড নম্বর যুক্ত করা নেই।</p>
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-1">
                                {premiumSettingsForm.blacklistedNumbers.map((num, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between p-2.5 bg-slate-50 hover:bg-rose-50/50 rounded-xl border border-slate-200 transition-colors"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                                      <span className="font-mono text-xs font-bold text-slate-800">{num}</span>
                                    </div>
                                    <button
                                      onClick={() => handleRemoveBlacklist(num)}
                                      className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white transition-colors"
                                      title="ব্লকলিস্ট থেকে সরান"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end">
                          <button
                            onClick={() => setShowBlacklistModal(false)}
                            className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors"
                          >
                            বন্ধ করুন
                          </button>
                        </div>
                      </motion.div>
                    </div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {activeTab === 'trash' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Trash</h1>
                    <p className="text-slate-500">Manage deleted items. You can restore or permanently delete them.</p>
                  </div>

                  {/* Search and Filter Section (Red rectangle in screenshot) */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                      {(['all', 'order', 'user', 'product'] as const).map(type => (
                        <button
                          key={type}
                          onClick={() => setTrashTypeFilter(type)}
                          className={cn(
                            "px-3 py-1.5 rounded-lg font-bold capitalize transition-all",
                            trashTypeFilter === type 
                              ? "bg-white text-indigo-600 shadow-sm" 
                              : "text-slate-500 hover:text-slate-900"
                          )}
                        >
                          {type === 'all' ? `All (${trashItems.length})` : 
                           type === 'order' ? `Orders (${trashItems.filter(t => t.type === 'order').length})` :
                           type === 'user' ? `Users (${trashItems.filter(t => t.type === 'user').length})` :
                           `Products (${trashItems.filter(t => t.type === 'product').length})`}
                        </button>
                      ))}
                    </div>

                    <div className="relative min-w-[240px] sm:min-w-[300px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search trash items..."
                        value={trashSearchQuery}
                        onChange={(e) => setTrashSearchQuery(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-9 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all shadow-sm text-slate-900"
                      />
                      {trashSearchQuery && (
                        <button
                          onClick={() => setTrashSearchQuery('')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full"
                          title="Clear search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                  {/* Top Horizontal & Vertical Scroll Helper Bar */}
                  <div className="flex flex-wrap items-center justify-between px-4 py-2.5 bg-gradient-to-r from-slate-50 via-indigo-50/40 to-slate-50 border-b border-slate-200 text-xs">
                    <div className="flex items-center gap-2 text-slate-700 font-medium">
                      <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-600"></span>
                      </span>
                      <ArrowRightLeft className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>সবগুলো কলাম দেখতে ডানে-বামে স্ক্রোল করুন বা পাশের বাটনগুলো ব্যবহার করুন</span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('start')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="একদম শুরুতে যান (First)"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>শুরুতে</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('left')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Left (বামে যান)"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>বামে যান</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('right')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Right (ডানে যান)"
                      >
                        <span>ডানে যান</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('end')}
                        className="px-3 py-1.5 bg-indigo-600 text-white hover:bg-indigo-700 rounded-xl transition-all shadow-md shadow-indigo-500/20 active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll to End (অ্যাকশন বাটন দেখতে সবার ডানে যান)"
                      >
                        <span>অ্যাকশন দেখতে ডানে যান</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>

                      <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

                      <button
                        type="button"
                        onClick={() => scrollVertical('up')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Up (উপরে যান)"
                      >
                        <ChevronUp className="w-4 h-4" />
                        <span>উপরে যান</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollVertical('down')}
                        className="px-2.5 py-1.5 bg-white text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all shadow-sm active:scale-95 flex items-center gap-1 font-bold text-xs cursor-pointer"
                        title="Scroll Down (নিচে যান)"
                      >
                        <span>নিচে যান</span>
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Horizontal Scrollable Table Wrapper */}
                  <div 
                    ref={trashTableRef}
                    className="overflow-x-auto scroll-smooth pb-2 [scrollbar-width:auto] [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-indigo-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-indigo-500"
                  >
                    <table className="w-full min-w-[1300px] text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Type</th>
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Order ID</th>
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Details</th>
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Order Data</th>
                          {/* 1. Order Date (অর্ডারের তারিখ) */}
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <div className="flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                              <span>Order Date</span>
                            </div>
                            <span className="text-[10px] text-slate-400 font-normal lowercase block">অর্ডারের তারিখ</span>
                          </th>
                          {/* 2. Approve Date (কত তারিখে approve হয়েছিল) */}
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <div className="flex items-center gap-1">
                              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Approve Date</span>
                            </div>
                            <span className="text-[10px] text-slate-400 font-normal lowercase block">অ্যাপ্রুভের তারিখ</span>
                          </th>
                          {/* 3. Delete Date (কবে delete হলো) */}
                          <th className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <div className="flex items-center gap-1">
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              <span>Delete Date</span>
                            </div>
                            <span className="text-[10px] text-slate-400 font-normal lowercase block">কবে ডিলিট হলো</span>
                          </th>
                          <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right sticky right-0 bg-slate-50/95 backdrop-blur-sm shadow-[-8px_0_12px_rgba(0,0,0,0.06)] z-20">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredTrashItems.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-6 py-12 text-center text-slate-500">
                              <Trash2 className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                              <p className="font-medium">
                                {trashItems.length === 0 ? "Trash is empty" : "No matching items found"}
                              </p>
                              <p className="text-xs mt-1">
                                {trashItems.length === 0 
                                  ? "Deleted items will appear here." 
                                  : `No items matched "${trashSearchQuery}".`}
                              </p>
                              {trashSearchQuery && (
                                <button
                                  type="button"
                                  onClick={() => setTrashSearchQuery('')}
                                  className="mt-3 px-4 py-1.5 bg-indigo-50 text-indigo-600 text-xs font-bold rounded-lg hover:bg-indigo-100 transition-colors cursor-pointer"
                                >
                                  Clear Search
                                </button>
                              )}
                            </td>
                          </tr>
                        ) : (
                          filteredTrashItems.map((item, i) => {
                            // Order Date
                            const rawOrderDate = item.type === 'order' ? (item.data.createdAt || item.data.date) : item.data.createdAt;
                            const ordDateFormatted = formatDateTime(rawOrderDate);

                            // Approve Date
                            const isOrderCompleted = item.type === 'order' && item.data.status === 'completed';
                            const rawApproveDate = item.type === 'order'
                              ? (item.data.approvedAt || item.data.completedAt || (isOrderCompleted ? item.data.updatedAt : null))
                              : (item.type === 'user' ? item.data.approvedAt : null);
                            const apprDateFormatted = formatDateTime(rawApproveDate);

                            // Delete Date
                            const delDateFormatted = formatDateTime(item.deletedAt);

                            return (
                              <tr key={item.id || `trash-${i}`} className="hover:bg-slate-50 transition-colors group">
                                {/* Type */}
                                <td className="px-5 py-4 whitespace-nowrap">
                                  <span className={cn(
                                    "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                                    item.type === 'user' ? "bg-blue-100 text-blue-700" :
                                    item.type === 'order' ? "bg-amber-100 text-amber-700" :
                                    "bg-purple-100 text-purple-700"
                                  )}>
                                    {item.type}
                                  </span>
                                </td>

                                {/* Order ID */}
                                <td className="px-5 py-4 whitespace-nowrap">
                                  {item.type === 'order' ? (
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-1 rounded-lg text-xs">
                                        A{item.id?.slice(0, 3)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(item.id || '');
                                          alert('Order ID copied: ' + item.id);
                                        }}
                                        className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50 transition-colors cursor-pointer"
                                        title={`Full ID: ${item.id} (Click to copy)`}
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ) : item.type === 'user' ? (
                                    <span className="font-mono font-bold text-slate-700 text-xs">
                                      UID: {item.data.userId || item.id?.slice(0, 6) || 'N/A'}
                                    </span>
                                  ) : (
                                    <span className="font-mono text-xs text-slate-500">
                                      PID: {item.id?.slice(0, 6)}
                                    </span>
                                  )}
                                </td>

                                {/* Details */}
                                <td className="px-5 py-4">
                                  <div className="text-sm font-bold text-slate-900">
                                    {item.type === 'user' ? item.data.displayName : 
                                     item.type === 'order' ? item.data.serviceTitle : 
                                     (item.data.titleBn || item.data.titleEn)}
                                  </div>
                                  <div className="text-xs text-slate-500 mt-1 space-y-0.5">
                                    {item.type === 'user' ? (
                                      <>
                                        <div className="truncate max-w-[220px]">{item.data.email}</div>
                                        <span className="font-mono font-bold text-indigo-600">ID: {item.data.userId || 'N/A'}</span>
                                        {item.data.orders && item.data.orders.length > 0 && (
                                          <div className="mt-2 p-2 bg-slate-100 rounded-lg max-h-20 overflow-y-auto">
                                            <p className="font-bold text-slate-700 text-[10px]">Orders ({item.data.orders.length}):</p>
                                            {item.data.orders.map((o: any, j: number) => (
                                              <p key={o.id || `trash-order-${j}`} className="text-[10px] text-slate-600">{o.serviceTitle} - {o.status}</p>
                                            ))}
                                          </div>
                                        )}
                                      </>
                                    ) : item.type === 'order' ? (
                                      <>
                                        <p className="text-slate-600">User: <span className="font-medium text-slate-800">{item.data.userEmail}</span></p>
                                        <p className="font-mono font-bold text-indigo-600">User ID: {item.data.userId || allUsers.find(u => u.uid === item.data.uid)?.userId || 'N/A'}</p>
                                      </>
                                    ) : (
                                      <p className="text-slate-500">Product ID: {item.id}</p>
                                    )}
                                  </div>
                                </td>

                                {/* Order Data */}
                                <td className="px-5 py-4">
                                  {item.type === 'order' ? (
                                    <div className="space-y-2">
                                      {item.data.data && (
                                        <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-wrap text-xs text-slate-600 font-mono relative group max-h-32 overflow-y-auto w-64 md:w-80">
                                          {item.data.data}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              navigator.clipboard.writeText(item.data.data || '');
                                            }}
                                            className="absolute top-1 right-1 p-1.5 bg-white border border-slate-200 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity hover:text-indigo-600 hover:border-indigo-200 shadow-sm cursor-pointer"
                                            title="Copy Data"
                                          >
                                            <Copy className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      )}
                                      {(!item.data.data && (!item.data.fileURLs || item.data.fileURLs.length === 0)) && '-'}
                                      {item.data.fileURLs && item.data.fileURLs.length > 0 && (
                                        <div className="grid gap-1 mt-2">
                                          {item.data.fileURLs.map((url: string, urlIndex: number) => (
                                            <button
                                              type="button"
                                              key={`trash-file-${urlIndex}`}
                                              onClick={() => {
                                                const safeTitle = (item.data.serviceTitle || 'order').replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                                const ext = getExtensionFromUrl(url);
                                                downloadFile(url, `${safeTitle}_user_file_${urlIndex + 1}.${ext}`);
                                              }}
                                              className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 bg-indigo-50 p-1.5 rounded-md border border-indigo-100 w-max cursor-pointer"
                                            >
                                              <Download className="w-3 h-3" />
                                              Document {urlIndex + 1}
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400 italic">N/A</span>
                                  )}
                                </td>

                                {/* 1. Order Date (অর্ডারের মূল তারিখ) */}
                                <td className="px-5 py-4 whitespace-nowrap text-xs text-slate-600">
                                  {ordDateFormatted ? (
                                    <div className="space-y-0.5">
                                      <div className="flex items-center gap-1.5 font-bold text-slate-800">
                                        <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                        <span>{ordDateFormatted.dateStr}</span>
                                      </div>
                                      <p className="text-[10px] text-slate-400 font-medium pl-5 font-mono">
                                        {ordDateFormatted.timeStr}
                                      </p>
                                    </div>
                                  ) : item.type === 'order' && item.data.date ? (
                                    <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                      <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                      <span>{item.data.date}</span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 italic">-</span>
                                  )}
                                </td>

                                {/* 2. Approve Date (কত তারিখে approve হয়েছিল) */}
                                <td className="px-5 py-4 whitespace-nowrap text-xs">
                                  {item.type === 'order' ? (
                                    isOrderCompleted || apprDateFormatted ? (
                                      apprDateFormatted ? (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center gap-1.5 font-bold text-emerald-700">
                                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                            <span>{apprDateFormatted.dateStr}</span>
                                          </div>
                                          <p className="text-[10px] text-slate-400 font-medium pl-5 font-mono">
                                            {apprDateFormatted.timeStr}
                                          </p>
                                        </div>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          <CheckCircle className="w-3 h-3 text-emerald-600" />
                                          অনুমোদিত (অ্যাপ্রুভড)
                                        </span>
                                      )
                                    ) : (
                                      <span className={cn(
                                        "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold",
                                        item.data.status === 'rejected' ? "bg-red-50 text-red-600 border border-red-200" :
                                        item.data.status === 'processing' ? "bg-blue-50 text-blue-600 border border-blue-200" :
                                        "bg-amber-50 text-amber-700 border border-amber-200"
                                      )}>
                                        {item.data.status === 'rejected' ? 'বাতিলকৃত' : 
                                         item.data.status === 'processing' ? 'প্রসেসিং' : 'পেন্ডিং / অনুমোদন হয়নি'}
                                      </span>
                                    )
                                  ) : item.type === 'user' ? (
                                    item.data.isApproved === true ? (
                                      apprDateFormatted ? (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center gap-1.5 font-bold text-emerald-700">
                                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                            <span>{apprDateFormatted.dateStr}</span>
                                          </div>
                                          <p className="text-[10px] text-slate-400 font-medium pl-5 font-mono">
                                            {apprDateFormatted.timeStr}
                                          </p>
                                        </div>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          <CheckCircle className="w-3 h-3 text-emerald-600" />
                                          অনুমোদিত
                                        </span>
                                      )
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                        পেন্ডিং অনুমোদন
                                      </span>
                                    )
                                  ) : (
                                    <span className="text-slate-400 italic">-</span>
                                  )}
                                </td>

                                {/* 3. Delete Date (কবে ডিলিট হলো) */}
                                <td className="px-5 py-4 whitespace-nowrap text-xs">
                                  {delDateFormatted ? (
                                    <div className="space-y-0.5">
                                      <div className="flex items-center gap-1.5 font-bold text-rose-700">
                                        <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                        <span>{delDateFormatted.dateStr}</span>
                                      </div>
                                      <p className="text-[10px] text-slate-400 font-medium pl-5 font-mono">
                                        {delDateFormatted.timeStr}
                                      </p>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 italic">N/A</span>
                                  )}
                                </td>

                                {/* Actions Column (Sticky on right side) */}
                                <td className="px-6 py-4 whitespace-nowrap text-right space-x-1.5 sticky right-0 bg-white/95 group-hover:bg-slate-50/95 backdrop-blur-sm shadow-[-8px_0_12px_rgba(0,0,0,0.06)] z-10">
                                  {/* Eye view button */}
                                  <button 
                                    type="button"
                                    onClick={() => setViewingTrashItem(item)}
                                    className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all cursor-pointer shadow-sm border border-slate-200 hover:border-indigo-200"
                                    title="View Details (সম্পূর্ণ তথ্য ও টাইমলাইন দেখুন)"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                  <button 
                                    type="button"
                                    onClick={() => handleDownloadTrashFile(item)}
                                    className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all cursor-pointer shadow-sm border border-slate-200 hover:border-indigo-200"
                                    title="Download Data"
                                  >
                                    <Download className="w-4 h-4" />
                                  </button>
                                  <button 
                                    type="button"
                                    onClick={() => restoreItem(item)}
                                    className="p-2 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all cursor-pointer shadow-sm border border-slate-200 hover:border-emerald-200"
                                    title="Restore (রিস্টোর করুন)"
                                  >
                                    <RotateCcw className="w-4 h-4" />
                                  </button>
                                  <button 
                                    type="button"
                                    onClick={() => permanentDeleteItem(item)}
                                    className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all cursor-pointer shadow-sm border border-slate-200 hover:border-red-200"
                                    title="Delete Permanently (স্থায়ীভাবে ডিলিট)"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Bottom Horizontal & Vertical Scroll Controls */}
                  <div className="flex flex-wrap items-center justify-between px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 gap-2">
                    <span className="font-medium text-slate-500">
                      মোট আইটেম: {filteredTrashItems.length} টি • সম্পূর্ণ তথ্য ও অ্যাকশন দেখতে ডানে-বামে বা উপরে-নিচে স্ক্রোল করুন
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('start')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="একদম শুরুতে যান (First)"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>শুরুতে</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('left')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Left"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>বামে</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('right')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll Right"
                      >
                        <span>ডানে</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrashTable('end')}
                        className="px-2.5 py-1 bg-indigo-600 text-white hover:bg-indigo-700 rounded-lg shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="Scroll to End (অ্যাকশন দেখতে ডানে যান)"
                      >
                        <span>অ্যাকশন দেখতে ডানে যান</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>

                      <div className="h-4 w-px bg-slate-300 mx-0.5" />

                      <button
                        type="button"
                        onClick={() => scrollVertical('up')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="উপরে যান"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>উপরে</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollVertical('down')}
                        className="px-2.5 py-1 bg-white text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 shadow-sm flex items-center gap-1 font-bold cursor-pointer transition-colors"
                        title="নিচে যান"
                      >
                        <span>নিচে</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'recharge-requests' && (
              <div className="space-y-8">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Recharge Requests</h1>
                    <p className="text-slate-500">Review and approve user balance recharge requests.</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search by Email or TrxID..." 
                      value={rechargeSearchQuery || ''}
                      onChange={(e) => setRechargeSearchQuery(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-sm w-64 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500"></th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Amount & Method</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Transaction Details</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
                          <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRechargeRequests.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-slate-500 italic">
                              No recharge requests found.
                            </td>
                          </tr>
                        ) : (
                          filteredRechargeRequests.map((order, i) => (
                            <tr key={order.id || `recharge-${i}`} className="hover:bg-slate-50 transition-colors">
                              <td className="px-6 py-4">
                                <p className="text-sm font-bold text-slate-900">{order.userEmail}</p>
                                <p className="text-[10px] text-indigo-600 font-mono font-bold mt-1">ID: {allUsers.find(u => u.uid === order.uid)?.userId || 'N/A'}</p>
                                <p className="text-[10px] text-slate-400">{order.createdAt?.toDate?.()?.toLocaleString()}</p>
                              </td>
                              <td className="px-6 py-4">
                                <p className="text-sm font-black text-emerald-600">৳{order.amount}</p>
                                <p className="text-[10px] text-slate-500">Manual Recharge</p>
                              </td>
                              <td className="px-6 py-4">
                                <div className="space-y-1">
                                  <p className="text-xs font-medium text-slate-700">Sender: <span className="font-bold">{order.senderNumber}</span></p>
                                  <p className="text-xs font-medium text-slate-700">TrxID: <span className="font-bold text-indigo-600">{order.trxID}</span></p>
                                </div>
                              </td>
                              <td className="px-6 py-4">
                                <span className={cn(
                                  "inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                  order.status === 'pending' ? "bg-amber-100 text-amber-700" :
                                  order.status === 'processing' ? "bg-blue-100 text-blue-700" :
                                  order.status === 'completed' ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                                )}>
                                  {order.status}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {order.status === 'pending' && (
                                    <>
                                      <button 
                                        disabled={isProcessing}
                                        onClick={async () => {
                                          if (isProcessing) return;
                                          setIsProcessing(true);
                                          try {
                                            const matchedUser = allUsers.find(
                                              u => u.uid === order.uid || (order.userEmail && u.email?.toLowerCase() === order.userEmail.toLowerCase())
                                            );
                                            const targetUid = order.uid || matchedUser?.uid || '';
                                            let resolvedDocId = targetUid;
                                            let liveBalance = Number(matchedUser?.balance ?? 0);
                                            let foundInFirestore = false;

                                            // Attempt a live read for accuracy, but fall back cleanly to cached balance if read quota is exceeded
                                            try {
                                              if (targetUid) {
                                                const directSnap = await getDoc(doc(db, 'users', targetUid));
                                                if (directSnap.exists()) {
                                                  resolvedDocId = directSnap.id;
                                                  liveBalance = Number(directSnap.data().balance ?? 0);
                                                  foundInFirestore = true;
                                                }
                                              }

                                              if (!foundInFirestore && targetUid) {
                                                const byUidSnap = await getDocs(query(collection(db, 'users'), where('uid', '==', targetUid), limit(1)));
                                                if (!byUidSnap.empty) {
                                                  resolvedDocId = byUidSnap.docs[0].id;
                                                  liveBalance = Number(byUidSnap.docs[0].data().balance ?? 0);
                                                  foundInFirestore = true;
                                                }
                                              }

                                              if (!foundInFirestore && order.userEmail) {
                                                const emailLower = order.userEmail.trim().toLowerCase();
                                                const byEmailSnap = await getDocs(query(collection(db, 'users'), where('email', '==', emailLower), limit(1)));
                                                if (!byEmailSnap.empty) {
                                                  resolvedDocId = byEmailSnap.docs[0].id;
                                                  liveBalance = Number(byEmailSnap.docs[0].data().balance ?? 0);
                                                  foundInFirestore = true;
                                                }
                                              }
                                            } catch (readErr: any) {
                                              console.warn('Live user balance read skipped (using cached user data):', readErr?.message || readErr);
                                            }

                                            if (!foundInFirestore && !matchedUser) {
                                              alert('User not found.');
                                              return;
                                            }

                                            const rechargeAmount = Number(order.amount || 0);
                                            const newBalance = (Number.isFinite(liveBalance) ? liveBalance : 0) + (Number.isFinite(rechargeAmount) ? rechargeAmount : 0);

                                            await updateUserBalance(resolvedDocId, newBalance);
                                            await updateOrderStatus(order.id!, 'completed', `Recharge of ৳${rechargeAmount} approved.`);
                                            setSuccessMessage({ title: 'Success!', message: `Recharge of ৳${rechargeAmount} approved and balance updated (New Balance: ৳${newBalance}).` });
                                            setShowSuccess(true);
                                          } catch (err: any) {
                                            console.warn('Notice while approving recharge:', err?.message || err);
                                            alert('রিচার্জ এপ্রুভ করতে সমস্যা হয়েছে: ' + (err?.message || String(err)));
                                          } finally {
                                            setIsProcessing(false);
                                          }
                                        }}
                                        className="p-2 bg-emerald-50 text-emerald-600 rounded-xl hover:bg-emerald-100 transition-all disabled:opacity-50"
                                        title="Approve Recharge"
                                      >
                                        <CheckCircle className="w-4 h-4" />
                                      </button>
                                      <button 
                                        onClick={() => updateOrderStatus(order.id!, 'rejected', 'Recharge request rejected by admin.')}
                                        className="p-2 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-all"
                                        title="Reject Recharge"
                                      >
                                        <XCircle className="w-4 h-4" />
                                      </button>
                                    </>
                                  )}
                                  <button 
                                    onClick={() => setDeleteConfirm({ type: 'order', id: order.id! })}
                                    className="p-2 bg-slate-50 text-slate-400 rounded-xl hover:bg-red-50 hover:text-red-600 transition-all"
                                    title="Delete Request"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'sub-admins' && (
              userProfile.role === 'admin' 
                ? (
                    <>
                      <SubAdminPanel allUsers={allUsers} updateUser={updateUser} />
                      {isMessageModalOpen && messageUser && (
                        <MessageModal 
                          user={messageUser} 
                          globalSettings={globalSettings} 
                          onClose={() => setIsMessageModalOpen(false)} 
                        />
                      )}
                    </>
                  )
                : <div className="p-10 text-center text-red-500 font-bold bg-white rounded-2xl border">মেইন এডমিন ব্যাতিত কেউ দেখতে পারবে না</div>
            )}

            {activeTab === 'notifications' && (
              <div className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">Notification Center</h1>
                    <p className="text-slate-500">Send customized messages to your users via Email or WhatsApp.</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {selectedUserIds.length > 0 && (
                      <button 
                        onClick={() => setNotificationModalOpen('selected')}
                        className="px-6 py-2.5 bg-emerald-600 text-white rounded-full text-sm font-bold shadow-lg shadow-emerald-500/20 hover:bg-emerald-700 transition-all flex items-center gap-2"
                      >
                        <Send className="w-4 h-4" />
                        Send to Selected ({selectedUserIds.length})
                      </button>
                    )}
                    <button 
                      onClick={() => setNotificationModalOpen('all')}
                      className="px-6 py-2.5 bg-indigo-600 text-white rounded-full text-sm font-bold shadow-lg shadow-indigo-500/20 hover:bg-indigo-700 transition-all flex items-center gap-2"
                    >
                      <Megaphone className="w-4 h-4" />
                      Broadcast to All Users
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-2 space-y-6">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
                      <h3 className="font-bold text-lg flex items-center gap-2">
                        <MessageSquare className="w-5 h-5 text-indigo-600" />
                        Quick Message
                      </h3>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">Subject (for Email)</label>
                          <input 
                            type="text"
                            value={notificationSubject}
                            onChange={(e) => setNotificationSubject(e.target.value)}
                            className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                            placeholder="Enter subject..."
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">Message Content</label>
                          <textarea 
                            rows={6}
                            value={notificationMessage}
                            onChange={(e) => setNotificationMessage(e.target.value)}
                            className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none"
                            placeholder="Type your message here..."
                          />
                        </div>
                      </div>
                    </div>

                    <div className="bg-indigo-50 rounded-2xl border border-indigo-100 p-6 flex items-start gap-4">
                      <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center shrink-0">
                        <Info className="w-5 h-5 text-indigo-600" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-indigo-900">How it works</p>
                        <p className="text-xs text-indigo-700 leading-relaxed">
                          When you click "Send", the system will generate a direct link for WhatsApp or Email. 
                          For individual users, it uses their registered contact details. 
                          For broadcasts, you can select users from the list below to send messages sequentially.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col h-[600px]">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-lg">Users List</h3>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                            {selectedUserIds.length} Selected
                          </span>
                        </div>
                      </div>

                      <div className="relative mb-4">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input 
                          type="text"
                          placeholder="Search users..."
                          value={notificationUserSearch}
                          onChange={(e) => setNotificationUserSearch(e.target.value)}
                          className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                        />
                      </div>

                      <div className="flex items-center justify-between px-2 py-2 bg-slate-50 rounded-lg mb-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input 
                            type="checkbox"
                            checked={selectedUserIds.length === allUsers.filter(u => !isAdminAccount(u)).length && allUsers.filter(u => !isAdminAccount(u)).length > 0}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedUserIds(allUsers.filter(u => !isAdminAccount(u)).map(u => u.uid));
                              } else {
                                setSelectedUserIds([]);
                              }
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="text-xs font-bold text-slate-600">Select All</span>
                        </label>
                        {selectedUserIds.length > 0 && (
                          <button 
                            onClick={() => setSelectedUserIds([])}
                            className="text-[10px] font-bold text-red-500 hover:text-red-600 uppercase"
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                        {allUsers
                          .filter(u => 
                            !isAdminAccount(u) && (
                              u.displayName?.toLowerCase().includes(notificationUserSearch.toLowerCase()) ||
                              u.email?.toLowerCase().includes(notificationUserSearch.toLowerCase()) ||
                              u.userId?.toLowerCase().includes(notificationUserSearch.toLowerCase())
                            )
                          )
                          .map((u, i) => (
                            <div 
                              key={u.uid || `notify-user-${i}`} 
                              className={cn(
                                "flex items-center justify-between p-3 rounded-xl border transition-all group",
                                selectedUserIds.includes(u.uid) 
                                  ? "bg-indigo-50 border-indigo-200" 
                                  : "bg-white border-slate-100 hover:border-slate-200"
                              )}
                            >
                              <div className="flex items-center gap-3">
                                <input 
                                  type="checkbox"
                                  checked={selectedUserIds.includes(u.uid)}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedUserIds([...selectedUserIds, u.uid]);
                                    } else {
                                      setSelectedUserIds(selectedUserIds.filter(id => id !== u.uid));
                                    }
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <img src={u.photoURL} alt="" className="w-8 h-8 rounded-full border border-slate-200" />
                                <div>
                                  <p className="text-sm font-bold text-slate-900 line-clamp-1">{u.displayName}</p>
                                  <p className="text-[10px] text-slate-500">{u.userId || u.email}</p>
                                </div>
                              </div>
                              <button 
                                onClick={() => setNotificationModalOpen(u)}
                                className="p-2 bg-slate-50 text-slate-400 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 transition-all opacity-0 group-hover:opacity-100"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'rate-guard' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-black tracking-tight flex items-center gap-2.5 text-slate-900">
                      <ShieldAlert className="w-7 h-7 text-rose-600" />
                      প্রোভাইডার রেট মনিটর ও লস প্রোটেকশন (Rate Guard)
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                      প্রোভাইডার (apiprotal.com) সার্ভিসের রেট বাড়ালে বা আপনার বিক্রয় মূল্যের চেয়ে খরচ বেশি হলে সাথে সাথে ওয়েবসাইটে সিগনাল, অ্যালার্ট সাউন্ড এবং টেলিগ্রাম/SMS সতর্কবার্তা পাবেন।
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runRateGuardCheck(true)}
                      disabled={isCheckingRates}
                      className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-rose-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className={cn("w-4 h-4", isCheckingRates && "animate-spin")} />
                      {isCheckingRates ? 'লাইভ রেট চেক হচ্ছে...' : 'এখনই লাইভ রেট চেক করুন'}
                    </button>
                  </div>
                </div>

                {rateCheckFeedback && (
                  <div
                    className={cn(
                      "p-4 rounded-2xl border text-sm font-bold flex items-center justify-between gap-3",
                      rateCheckFeedback.type === 'ok'
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : rateCheckFeedback.type === 'warn'
                        ? "bg-rose-50 border-rose-200 text-rose-800"
                        : "bg-amber-50 border-amber-200 text-amber-800"
                    )}
                  >
                    <span>{rateCheckFeedback.text}</span>
                    <button type="button" onClick={() => setRateCheckFeedback(null)} className="p-1 hover:bg-black/5 rounded-lg">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Protection Controls Card */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <h3 className="font-bold text-slate-900 flex items-center gap-2">
                      <Activity className="w-5 h-5 text-indigo-600" />
                      অটোমেটিক লস প্রোটেকশন সেটিংস
                    </h3>
                    <span className="text-xs text-slate-500 font-medium">
                      সর্বশেষ চেক: {globalSettings?.lastRateCheckAt ? new Date(globalSettings.lastRateCheckAt).toLocaleString() : 'এখনো চেক হয়নি'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-slate-800">রেট গার্ড মনিটরিং</p>
                        <p className="text-[11px] text-slate-500">লাইভ ও ক্যাটালগ রেট ট্র্যাকিং</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPremiumSettingsForm((prev) => ({ ...prev, isRateGuardActive: !(prev.isRateGuardActive ?? true) }))}
                        className={cn("w-12 h-6 rounded-full transition-all relative shrink-0", (premiumSettingsForm.isRateGuardActive ?? true) ? "bg-emerald-600" : "bg-slate-300")}
                      >
                        <div className={cn("absolute top-1 w-4 h-4 bg-white rounded-full transition-all", (premiumSettingsForm.isRateGuardActive ?? true) ? "left-7" : "left-1")} />
                      </button>
                    </div>

                    <div className="p-4 bg-rose-50/70 rounded-xl border border-rose-200 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-rose-900">লস হলে সার্ভিস অটো-বন্ধ</p>
                        <p className="text-[11px] text-rose-700">খরচ ≥ বিক্রয় মূল্য হলে সার্ভিস বন্ধ হবে</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPremiumSettingsForm((prev) => ({ ...prev, isAutoPauseOnLoss: !prev.isAutoPauseOnLoss }))}
                        className={cn("w-12 h-6 rounded-full transition-all relative shrink-0", premiumSettingsForm.isAutoPauseOnLoss ? "bg-rose-600" : "bg-slate-300")}
                      >
                        <div className={cn("absolute top-1 w-4 h-4 bg-white rounded-full transition-all", premiumSettingsForm.isAutoPauseOnLoss ? "left-7" : "left-1")} />
                      </button>
                    </div>

                    <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-200 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-amber-900 flex items-center gap-1">
                          <Volume2 className="w-3.5 h-3.5" />
                          সাউন্ড সিগনাল অ্যালার্ট
                        </p>
                        <p className="text-[11px] text-amber-700">সতর্কতা এলে সাইটে বিপ সাউন্ড বাজবে</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPremiumSettingsForm((prev) => ({ ...prev, isRateAlertAudioEnabled: !(prev.isRateAlertAudioEnabled ?? true) }))}
                        className={cn("w-12 h-6 rounded-full transition-all relative shrink-0", (premiumSettingsForm.isRateAlertAudioEnabled ?? true) ? "bg-amber-600" : "bg-slate-300")}
                      >
                        <div className={cn("absolute top-1 w-4 h-4 bg-white rounded-full transition-all", (premiumSettingsForm.isRateAlertAudioEnabled ?? true) ? "left-7" : "left-1")} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700">প্রোভাইডার ক্যাটালগ URL (Public Rate Page)</label>
                      <input
                        type="text"
                        value={premiumSettingsForm.providerCatalogUrl || ''}
                        onChange={(e) => setPremiumSettingsForm((prev) => ({ ...prev, providerCatalogUrl: e.target.value }))}
                        placeholder="https://apiprotal.com"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700">ন্যূনতম লাভের সীমা (Min Profit Margin ৳)</label>
                      <input
                        type="number"
                        min={0}
                        value={premiumSettingsForm.minProfitMargin ?? 0}
                        onChange={(e) => setPremiumSettingsForm((prev) => ({ ...prev, minProfitMargin: Math.max(0, Number(e.target.value) || 0) }))}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateGlobalSettings({
                          isRateGuardActive: premiumSettingsForm.isRateGuardActive ?? true,
                          isAutoPauseOnLoss: Boolean(premiumSettingsForm.isAutoPauseOnLoss),
                          isRateAlertAudioEnabled: premiumSettingsForm.isRateAlertAudioEnabled ?? true,
                          minProfitMargin: Math.max(0, Number(premiumSettingsForm.minProfitMargin) || 0),
                          providerCatalogUrl: (premiumSettingsForm.providerCatalogUrl || 'https://apiprotal.com').trim(),
                          providerRateConfigs: activeRateConfigs
                        });
                        setSuccessMessage({ title: 'সংরক্ষিত!', message: 'রেট গার্ড সেটিংস ও বেসলাইন খরচ সফলভাবে সেভ হয়েছে।' });
                        setShowSuccess(true);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                    >
                      রেট গার্ড সেটিংস সেভ করুন
                    </button>
                  </div>
                </div>

                {/* Live Alerts Log */}
                {(globalSettings?.rateAlerts || []).length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                      <h3 className="font-bold text-slate-900 flex items-center gap-2">
                        <Bell className="w-5 h-5 text-rose-600" />
                        সাম্প্রতিক রেট সতর্কতা লগ ({unacknowledgedRateAlerts.length} নতুন)
                      </h3>
                      {unacknowledgedRateAlerts.length > 0 && (
                        <button
                          type="button"
                          onClick={handleAcknowledgeAllRateAlerts}
                          className="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg cursor-pointer"
                        >
                          সব ক্লিয়ার করুন
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {(globalSettings?.rateAlerts || []).map((al) => (
                        <div key={al.id} className={cn("p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3", !al.acknowledged ? "bg-rose-50/50" : "bg-white opacity-70")}>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full uppercase", al.reason === 'loss_risk' ? "bg-rose-600 text-white" : al.reason === 'provider_balance_low' ? "bg-amber-600 text-white" : "bg-orange-500 text-white")}>
                                {al.reason === 'loss_risk' ? 'লস ঝুঁকি' : al.reason === 'provider_balance_low' ? 'ব্যালেন্স কম' : al.reason === 'rate_increased' ? 'রেট বেড়েছে' : 'লাভ কম'}
                              </span>
                              <span className="text-xs font-bold text-slate-900">{al.serviceLabel}</span>
                              <span className="text-[11px] text-slate-400">{new Date(al.createdAt).toLocaleString()}</span>
                            </div>
                            <p className="text-xs text-slate-700 font-medium">{al.message}</p>
                          </div>
                          {!al.acknowledged && (
                            <button
                              type="button"
                              onClick={() => handleAcknowledgeSingleRateAlert(al.id)}
                              className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold shrink-0 cursor-pointer"
                            >
                              ঠিক আছে
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Per-Service Cost vs Selling Price Matrix */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-slate-900 flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-indigo-600" />
                        সার্ভিস ভিত্তিক খরচ বনাম বিক্রয় মূল্য মনিটর
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        প্রতিটি API সার্ভিসের জানা খরচ (৳) ও এন্ডপয়েন্ট স্লাগ সেট করুন — প্রোভাইডার রেট বাড়ালেই সিগনাল দিবে।
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                          <th className="py-3 px-4">সার্ভিস</th>
                          <th className="py-3 px-4">Endpoint Slug</th>
                          <th className="py-3 px-4">আপনার জানা খরচ (৳)</th>
                          <th className="py-3 px-4">লাইভ / সর্বশেষ রেট</th>
                          <th className="py-3 px-4">বিক্রয় মূল্য (৳)</th>
                          <th className="py-3 px-4">নিট লাভ</th>
                          <th className="py-3 px-4">স্ট্যাটাস / অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {Object.values(activeRateConfigs).map((cfg) => {
                          const prod = products.find((p) => p.id === cfg.serviceId);
                          const isApiOn = isServiceApiEnabledInSettings(cfg.serviceId, globalSettings);
                          const evalInfo = evaluateServiceRateRisk(cfg, prod, minMarginSetting);
                          const draftPrice = inlineSellingPrices[cfg.serviceId] ?? String(prod?.price ?? evalInfo.sellingPrice ?? 0);

                          return (
                            <tr key={cfg.serviceId} className={cn(evalInfo.status === 'loss_risk' ? "bg-rose-50/50" : evalInfo.status === 'rate_increased' ? "bg-amber-50/50" : "hover:bg-slate-50/60")}>
                              <td className="py-3.5 px-4">
                                <div className="font-bold text-slate-900">{cfg.serviceLabel}</div>
                                <div className="flex items-center gap-1.5 mt-1">
                                  <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold", isApiOn ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                                    {isApiOn ? 'API ON' : 'Manual'}
                                  </span>
                                  {prod && (
                                    <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold", prod.isActive ? "bg-indigo-50 text-indigo-700" : "bg-rose-100 text-rose-700")}>
                                      {prod.isActive ? 'সার্ভিস চালু' : 'সার্ভিস বন্ধ'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                <input
                                  type="text"
                                  value={cfg.endpointSlug || ''}
                                  onChange={(e) => {
                                    const next = {
                                      ...activeRateConfigs,
                                      [String(cfg.serviceId)]: { ...cfg, endpointSlug: e.target.value }
                                    };
                                    setPremiumSettingsForm((prev) => ({ ...prev, providerRateConfigs: next }));
                                  }}
                                  className="w-40 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </td>
                              <td className="py-3.5 px-4">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  value={cfg.expectedCost}
                                  onChange={(e) => {
                                    const nextCost = Math.max(0, Number(e.target.value) || 0);
                                    const next = {
                                      ...activeRateConfigs,
                                      [String(cfg.serviceId)]: { ...cfg, expectedCost: nextCost }
                                    };
                                    setPremiumSettingsForm((prev) => ({ ...prev, providerRateConfigs: next }));
                                  }}
                                  className="w-24 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </td>
                              <td className="py-3.5 px-4 font-mono">
                                {cfg.lastSeenCost !== undefined ? (
                                  <div>
                                    <span className={cn("font-black", cfg.lastSeenCost > cfg.expectedCost ? "text-rose-600" : "text-slate-800")}>
                                      ৳{cfg.lastSeenCost}
                                    </span>
                                    {cfg.lastSeenCost > cfg.expectedCost && (
                                      <span className="ml-1 text-[10px] font-bold text-rose-600">
                                        (+৳{(cfg.lastSeenCost - cfg.expectedCost).toFixed(2)})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">চেক হয়নি</span>
                                )}
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    value={draftPrice}
                                    onChange={(e) => setInlineSellingPrices((prev) => ({ ...prev, [cfg.serviceId]: e.target.value }))}
                                    className="w-20 px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                                  />
                                  {prod && Number(draftPrice) !== Number(prod.price) && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const newP = Math.max(0, Number(draftPrice) || 0);
                                        await updateProduct(cfg.serviceId, { price: newP });
                                        setInlineSellingPrices((prev) => {
                                          const copy = { ...prev };
                                          delete copy[cfg.serviceId];
                                          return copy;
                                        });
                                      }}
                                      className="px-2 py-1.5 bg-indigo-600 text-white rounded-lg text-[10px] font-bold hover:bg-indigo-700 cursor-pointer"
                                    >
                                      দাম সেভ
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-mono font-black">
                                <span className={cn(evalInfo.netProfit <= 0 ? "text-rose-600" : evalInfo.status === 'low_margin' ? "text-amber-600" : "text-emerald-600")}>
                                  ৳{evalInfo.netProfit}
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={cn(
                                      "px-2 py-1 rounded-lg text-[10px] font-bold",
                                      evalInfo.status === 'loss_risk'
                                        ? "bg-rose-600 text-white"
                                        : evalInfo.status === 'rate_increased'
                                        ? "bg-orange-500 text-white"
                                        : evalInfo.status === 'low_margin'
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-emerald-100 text-emerald-700"
                                    )}
                                  >
                                    {evalInfo.status === 'loss_risk'
                                      ? 'লস ঝুঁকি!'
                                      : evalInfo.status === 'rate_increased'
                                      ? 'রেট বেড়েছে!'
                                      : evalInfo.status === 'low_margin'
                                      ? 'লাভ কম'
                                      : 'লাভজনক'}
                                  </span>
                                  {cfg.lastSeenCost !== undefined && cfg.lastSeenCost !== cfg.expectedCost && (
                                    <button
                                      type="button"
                                      onClick={() => handleSyncExpectedCostFromLastSeen(cfg.serviceId)}
                                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer"
                                      title="নতুন প্রোভাইডার রেটটি বেসলাইন হিসেবে সেভ করুন"
                                    >
                                      রেট মেনে নিন
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="space-y-8">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
                  <p className="text-slate-500">Manage your profile and application preferences.</p>
                </div>

                <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-200">
                    <h3 className="font-bold text-lg">Admin Profile</h3>
                  </div>
                  <div className="p-6 space-y-6">
                    <div className="flex items-center gap-6">
                      <img 
                        src={profileForm.photoURL || 'https://ui-avatars.com/api/?name=Admin&background=random'} 
                        alt="Profile" 
                        className="w-24 h-24 rounded-2xl border-4 border-slate-100 shadow-sm object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div className="space-y-1">
                        <h4 className="font-bold text-slate-900">{userProfile?.displayName || 'Admin User'}</h4>
                        <p className="text-sm text-slate-500">{userProfile?.email}</p>
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-100 text-indigo-700 mt-2">
                          {userProfile?.role}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Display Name</label>
                        <input 
                          type="text"
                          value={profileForm.displayName || ''}
                          onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Enter your name"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">WhatsApp Number</label>
                        <input 
                          type="text"
                          value={profileForm.whatsapp || ''}
                          onChange={(e) => setProfileForm({ ...profileForm, whatsapp: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Enter WhatsApp number"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Password</label>
                        <input 
                          type="text"
                          value={profileForm.password || ''}
                          onChange={(e) => setProfileForm({ ...profileForm, password: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Enter new password"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Profile Photo URL</label>
                        <input 
                          type="text"
                          value={profileForm.photoURL || ''}
                          onChange={(e) => setProfileForm({ ...profileForm, photoURL: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Enter image URL"
                        />
                        <div className="mt-2">
                          <label className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-bold cursor-pointer hover:bg-slate-200 transition-all border border-slate-200">
                            <Upload className="w-4 h-4" />
                            Upload Custom Photo
                            <input 
                              type="file" 
                              className="hidden" 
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
                          </label>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4">
                      <button 
                        onClick={async () => {
                          try {
                            const userRef = doc(db, 'users', userProfile!.uid);
                            // Filter out undefined fields to prevent Firebase error
                            const updateFields: any = {};
                            if (profileForm.displayName !== undefined) updateFields.displayName = profileForm.displayName;
                            if (profileForm.photoURL !== undefined) updateFields.photoURL = profileForm.photoURL;
                            if (profileForm.whatsapp !== undefined) updateFields.whatsapp = profileForm.whatsapp;
                            if (profileForm.password !== undefined && profileForm.password !== '') updateFields.password = profileForm.password;
                            
                            await updateDoc(userRef, updateFields);
                            alert('Profile updated successfully!');
                            window.location.reload();
                          } catch (error) {
                            console.error("Error updating profile:", error);
                            alert('Failed to update profile. Please try again.');
                          }
                        }}
                        className="bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
                      >
                        Update Profile
                      </button>
                    </div>
                  </div>
                </div>

                {/* Global Settings Card */}
                <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-200">
                    <h3 className="font-bold text-lg flex items-center gap-2">
                      <Settings className="w-5 h-5 text-indigo-500" />
                      Global Application Settings
                    </h3>
                  </div>
                  <div className="p-6 space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Site Name</label>
                        <input 
                          type="text"
                          value={premiumSettingsForm.siteName || ''}
                          onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, siteName: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Application Name"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Site Description</label>
                        <input 
                          type="text"
                          value={premiumSettingsForm.siteDescription || ''}
                          onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, siteDescription: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="Subheadline / Platform"
                        />
                      </div>
                      <div className="space-y-2 sm:col-span-2">
                        <label className="text-sm font-medium text-slate-700">Logo (URL or Upload)</label>
                        <div className="flex flex-col sm:flex-row gap-4">
                          <input 
                            type="text"
                            value={premiumSettingsForm.logoUrl || ''}
                            onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, logoUrl: e.target.value })}
                            className="flex-1 px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                            placeholder="Logo URL"
                          />
                          <label className="flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-sm font-bold cursor-pointer hover:bg-indigo-100 transition-all border border-indigo-200">
                            <Upload className="w-4 h-4" />
                            Upload Logo
                            <input 
                              type="file" 
                              className="hidden" 
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  if (file.size > 1024 * 1024) {
                                    alert('Logo size should be less than 1MB');
                                    return;
                                  }
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setPremiumSettingsForm({ ...premiumSettingsForm, logoUrl: reader.result as string });
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
                      <div>
                        <h4 className="font-bold text-slate-900">Enable Service Management</h4>
                        <p className="text-sm text-slate-500">Show or hide the main services tab for users.</p>
                      </div>
                      <div 
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative cursor-pointer",
                          premiumSettingsForm.isServiceManagementActive ? "bg-emerald-500" : "bg-slate-300"
                        )} 
                        onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isServiceManagementActive: !prev.isServiceManagementActive }))}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                          premiumSettingsForm.isServiceManagementActive ? "left-7" : "left-1"
                        )} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
                      <div>
                        <h4 className="font-bold text-slate-900">Enable Premium Services</h4>
                        <p className="text-sm text-slate-500">Show or hide the premium services tab for users.</p>
                      </div>
                      <div 
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative cursor-pointer",
                          premiumSettingsForm.isPremiumFeatureActive ? "bg-emerald-500" : "bg-slate-300"
                        )} 
                        onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isPremiumFeatureActive: !prev.isPremiumFeatureActive }))}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                          premiumSettingsForm.isPremiumFeatureActive ? "left-7" : "left-1"
                        )} />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-700">Premium Unlock Fee (৳)</label>
                      <input 
                        type="number"
                        value={premiumSettingsForm.premiumUnlockFee || 0}
                        onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, premiumUnlockFee: Number(e.target.value) })}
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                        placeholder="e.g. 500"
                      />
                      <p className="text-xs text-slate-500">The amount deducted from user's balance to unlock premium services.</p>
                    </div>

                    <div className="flex items-center justify-between p-4 bg-emerald-50/50 rounded-xl border border-emerald-100">
                      <div>
                        <p className="text-sm font-bold text-slate-800">সবার জন্য ফ্রি প্রিমিয়াম (Free for All Users)</p>
                        <p className="text-xs text-slate-500 mt-0.5">চালু করলে কোনো ফি ছাড়াই সব ইউজার প্রিমিয়াম সার্ভিস ব্যবহার করতে পারবে (টাকা লাগবে না)। বন্ধ করলে ফি দিয়ে আনলক করতে হবে।</p>
                      </div>
                      <button 
                        onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isPremiumFreeForEveryone: !prev.isPremiumFreeForEveryone }))}
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative cursor-pointer",
                          premiumSettingsForm.isPremiumFreeForEveryone ? "bg-emerald-600" : "bg-slate-300"
                        )}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                          premiumSettingsForm.isPremiumFreeForEveryone ? "left-7" : "left-1"
                        )} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Bkash Number</label>
                        <input 
                          type="text"
                          value={premiumSettingsForm.bkashNumber || ''}
                          onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, bkashNumber: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="017XXXXXXXX"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Nagad Number</label>
                        <input 
                          type="text"
                          value={premiumSettingsForm.nagadNumber || ''}
                          onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nagadNumber: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="017XXXXXXXX"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">Rocket Number</label>
                        <input 
                          type="text"
                          value={premiumSettingsForm.rocketNumber || ''}
                          onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, rocketNumber: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                          placeholder="017XXXXXXXX"
                        />
                      </div>
                    </div>

                    <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-sm font-bold text-slate-800">
                          Minimum Recharge Amount (৳) / সর্বনিম্ন রিচার্জ (৳)
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            const cleanMin = Math.max(1, Number(premiumSettingsForm.minRechargeAmount) || 200);
                            setPremiumSettingsForm(prev => ({ ...prev, minRechargeAmount: cleanMin }));
                            await updateGlobalSettings({ minRechargeAmount: cleanMin });
                            setSuccessMessage({ title: 'Success!', message: `সর্বনিম্ন রিচার্জ ৳${cleanMin} সেভ করা হয়েছে।` });
                            setShowSuccess(true);
                          }}
                          className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
                        >
                          Save Min Recharge
                        </button>
                      </div>
                      <input 
                        type="number"
                        min={1}
                        value={premiumSettingsForm.minRechargeAmount ?? 200}
                        onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, minRechargeAmount: Number(e.target.value) })}
                        className="w-full px-4 py-2 bg-white border border-amber-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all"
                        placeholder="200"
                      />
                      <p className="text-xs text-amber-800">
                        ইউজার ব্যালেন্স রিচার্জ করার সময় সর্বনিম্ন কত টাকা রিচার্জ করতে হবে তা এখান থেকে নির্ধারণ করুন (ডিফল্ট: ৳200)।
                      </p>
                    </div>

                    {/* WhatsApp & Support Settings */}
                    <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-100 space-y-4">
                      <h4 className="font-bold text-emerald-900 flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-emerald-600" />
                        WhatsApp & Support Settings (হোয়াটসঅ্যাপ ও সাপোর্ট সেটিংস)
                      </h4>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">Account Activation WhatsApp Number</label>
                          <input 
                            type="text"
                            value={premiumSettingsForm.whatsappSupportNumber || ''}
                            onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, whatsappSupportNumber: e.target.value })}
                            className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all text-slate-800"
                            placeholder=""
                          />
                          <p className="text-[10px] text-emerald-700 font-bold">
                            * নতুন ইউজাররা সাইন-আপ করার পর অ্যাকাউন্ট অ্যাক্টিভেট করার জন্য এই হোয়াটসঅ্যাপ নম্বরে মেসেজ পাঠাবে। (ফাঁকা রাখলে নিচের এডমিন ফোন নম্বরে যাবে)
                          </p>
                        </div>

                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">WhatsApp Group Link</label>
                          <input 
                            type="text"
                            value={premiumSettingsForm.whatsappGroupLink || ''}
                            onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, whatsappGroupLink: e.target.value })}
                            className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all text-slate-800"
                            placeholder="https://chat.whatsapp.com/..."
                          />
                          <p className="text-xs text-slate-500">Leave empty to hide the group join button from users.</p>
                        </div>
                      </div>
                    </div>

                    {/* SMS Notification Settings */}
                    <div className="p-4 bg-indigo-50 rounded-xl border border-indigo-100 space-y-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-indigo-900 flex items-center gap-2">
                          <Smartphone className="w-4 h-4" />
                          SMS Notification Settings (অর্ডার এলার্ট এসএমএস সেটিংস)
                        </h4>
                        <button
                          onClick={() => setPremiumSettingsForm({ ...premiumSettingsForm, isSmsNotifyActive: !premiumSettingsForm.isSmsNotifyActive })}
                          className={cn(
                            "w-10 h-5 rounded-full transition-all relative",
                            premiumSettingsForm.isSmsNotifyActive ? "bg-indigo-600" : "bg-slate-300"
                          )}
                        >
                          <div className={cn(
                            "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all",
                            premiumSettingsForm.isSmsNotifyActive ? "right-0.5" : "left-0.5"
                          )} />
                        </button>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">SMS Notification Receiver Number</label>
                          <input 
                            type="text"
                            value={premiumSettingsForm.adminPhoneNumber || ''}
                            onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, adminPhoneNumber: e.target.value })}
                            className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                            placeholder=""
                          />
                          <p className="text-[10px] text-indigo-700">
                            * নতুন অর্ডার পেমেন্ট হলে এই নম্বরে এসএমএস এলার্ট যাবে।
                          </p>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-slate-700">SMS Gateway Token (GreenWeb)</label>
                          <input 
                            type="password"
                            value={premiumSettingsForm.smsGatewayToken || ''}
                            onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, smsGatewayToken: e.target.value })}
                            className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                            placeholder="Enter your API Token"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-indigo-600 font-medium">
                        * This token is used to send SMS alerts to your phone when new orders arrive. 
                        Get your token from <a href="https://greenweb.com.bd" target="_blank" className="underline">GreenWeb.com.bd</a>
                      </p>
                    </div>

                    <div className="p-4 bg-orange-50 rounded-xl border border-orange-100 space-y-4">
                      <h4 className="font-bold text-orange-900 flex items-center gap-2">
                        <Server className="w-4 h-4" />
                        Service API Settings
                      </h4>
                      
                      {/* Auto Sign Copy API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-slate-800">অটো সাইন কপি (Auto Sign Copy)</h5>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isAutoSignMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isAutoSignMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isAutoSignMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isAutoSignApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isAutoSignApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-orange-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isAutoSignApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isAutoSignApiActive && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-2 bg-orange-50 rounded-lg border border-orange-100">
                              <span className="text-xs font-bold text-orange-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isAutoSignTokenBased ? "bg-orange-500" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isAutoSignTokenBased: !prev.isAutoSignTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isAutoSignTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>
                            
                            {premiumSettingsForm.isAutoSignTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.autoSignTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, autoSignTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key</label>
                              <input 
                                type="password"
                                value={premiumSettingsForm.autoSignApiKey || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, autoSignApiKey: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all"
                                placeholder="Enter API Key for Auto Sign Copy"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Info Verification & Biometric Checker API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h5 className="font-bold text-slate-800">তথ্য যাচাই ও বায়োমেট্রিক চেকার (Info Verification & Biometric Checker)</h5>
                            <span
                              className={cn(
                                "text-[11px] font-bold px-2.5 py-0.5 rounded-full border",
                                globalSettings?.infoVerifyApiKey?.trim()
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              )}
                            >
                              {globalSettings?.infoVerifyApiKey?.trim() ? '✅ API Key সেভ করা আছে' : '⚠️ API Key সেভ করা নেই'}
                            </span>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isInfoVerifyMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isInfoVerifyMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isInfoVerifyMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isInfoVerifyApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isInfoVerifyApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-emerald-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isInfoVerifyApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isInfoVerifyApiActive && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-2 bg-emerald-50 rounded-lg border border-emerald-100">
                              <span className="text-xs font-bold text-emerald-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isInfoVerifyTokenBased ? "bg-emerald-500" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isInfoVerifyTokenBased: !prev.isInfoVerifyTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isInfoVerifyTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isInfoVerifyTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.infoVerifyTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, infoVerifyTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL (Biometric Checker / Info Verify)</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.infoVerifyApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, infoVerifyApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all text-xs"
                                placeholder="https://api.provider.com/api/v1/biometric-checker"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showInfoVerifyApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.infoVerifyApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, infoVerifyApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for Biometric Checker / Info Verification"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowInfoVerifyApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showInfoVerifyApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showInfoVerifyApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isInfoVerifyApiActive: premiumSettingsForm.isInfoVerifyApiActive,
                                isInfoVerifyMaintenance: premiumSettingsForm.isInfoVerifyMaintenance,
                                isInfoVerifyTokenBased: premiumSettingsForm.isInfoVerifyTokenBased,
                                infoVerifyTokenUrl: (premiumSettingsForm.infoVerifyTokenUrl || '').trim(),
                                infoVerifyApiUrl: (premiumSettingsForm.infoVerifyApiUrl || '').trim(),
                                infoVerifyApiKey: (premiumSettingsForm.infoVerifyApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Info Verification & Biometric Checker API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-emerald-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Info & Biometric Settings
                          </button>
                        </div>
                      </div>

                      {/* Server Copy API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-slate-800">তথ্য খুঁজুন / ছবি বের করুন (Server Copy)</h5>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isServerCopyMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isServerCopyMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isServerCopyMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isServerCopyApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isServerCopyApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isServerCopyApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isServerCopyApiActive && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-2 bg-blue-50 rounded-lg border border-blue-100">
                              <span className="text-xs font-bold text-blue-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isServerCopyTokenBased ? "bg-blue-500" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isServerCopyTokenBased: !prev.isServerCopyTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isServerCopyTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isServerCopyTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.serverCopyTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, serverCopyTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.serverCopyApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, serverCopyApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all text-xs"
                                placeholder="https://api.provider.com/v1/server-copy"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showServerCopyApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.serverCopyApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, serverCopyApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for Server Copy"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowServerCopyApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showServerCopyApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showServerCopyApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isServerCopyApiActive: premiumSettingsForm.isServerCopyApiActive,
                                isServerCopyMaintenance: premiumSettingsForm.isServerCopyMaintenance,
                                isServerCopyTokenBased: premiumSettingsForm.isServerCopyTokenBased,
                                serverCopyTokenUrl: (premiumSettingsForm.serverCopyTokenUrl || '').trim(),
                                serverCopyApiUrl: (premiumSettingsForm.serverCopyApiUrl || '').trim(),
                                serverCopyApiKey: (premiumSettingsForm.serverCopyApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Server Copy API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-blue-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-blue-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Server Copy Settings
                          </button>
                        </div>
                      </div>

                      {/* Auto NID API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h5 className="font-bold text-slate-800">অটো এনআইডি (Auto NID)</h5>
                            <span
                              className={cn(
                                "text-[11px] font-bold px-2.5 py-0.5 rounded-full border",
                                globalSettings?.autoNidApiKey?.trim()
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              )}
                            >
                              {globalSettings?.autoNidApiKey?.trim() ? '✅ API Key সেভ করা আছে' : '⚠️ API Key সেভ করা নেই'}
                            </span>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isAutoNidMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isAutoNidMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isAutoNidMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isAutoNidApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isAutoNidApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isAutoNidApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isAutoNidApiActive && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-2 bg-purple-50 rounded-lg border border-purple-100">
                              <span className="text-xs font-bold text-purple-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isAutoNidTokenBased ? "bg-purple-500" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isAutoNidTokenBased: !prev.isAutoNidTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isAutoNidTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isAutoNidTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.autoNidTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, autoNidTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="url"
                                value={premiumSettingsForm.autoNidApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, autoNidApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all text-sm"
                                placeholder="https://apiprotal.com/api/v1/autonidpdf"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key</label>
                              <div className="relative">
                                <input 
                                  type={showAutoNidApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.autoNidApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, autoNidApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all font-mono text-sm"
                                  placeholder="Enter API Key for Auto NID"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAutoNidApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showAutoNidApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showAutoNidApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isAutoNidApiActive: premiumSettingsForm.isAutoNidApiActive,
                                isAutoNidMaintenance: premiumSettingsForm.isAutoNidMaintenance,
                                isAutoNidTokenBased: premiumSettingsForm.isAutoNidTokenBased,
                                autoNidTokenUrl: (premiumSettingsForm.autoNidTokenUrl || '').trim(),
                                autoNidApiUrl: (premiumSettingsForm.autoNidApiUrl || '').trim(),
                                autoNidApiKey: (premiumSettingsForm.autoNidApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Auto NID settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-purple-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-purple-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Auto NID Settings
                          </button>
                        </div>
                      </div>

                      {/* Smart Voter Search API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-slate-800">স্মার্ট ভোটার সার্চ (Smart Voter Search)</h5>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isSmartVoterApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isSmartVoterApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-teal-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isSmartVoterApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isSmartVoterApiActive && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-2 bg-teal-50 rounded-lg border border-teal-100">
                              <span className="text-xs font-bold text-teal-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isSmartVoterTokenBased ? "bg-teal-500" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isSmartVoterTokenBased: !prev.isSmartVoterTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isSmartVoterTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>
                            
                            {premiumSettingsForm.isSmartVoterTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.smartVoterTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, smartVoterTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key</label>
                              <input 
                                type="password"
                                value={premiumSettingsForm.smartVoterApiKey || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, smartVoterApiKey: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all"
                                placeholder="Enter API Key for Smart Voter Search"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Voter List Download API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <h5 className="font-bold text-slate-800">ভোটার লিস্ট ডাউনলোড (Voter List Download)</h5>
                            <p className="text-[11px] text-slate-500">আসন বা ভোটার এলাকার নাম দিয়ে সরাসরি ভোটার লিস্ট PDF সংগ্রহ</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isVoterListApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isVoterListApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isVoterListApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isVoterListApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-indigo-50 rounded-lg border border-indigo-100">
                              <span className="text-xs font-bold text-indigo-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isVoterListTokenBased ? "bg-indigo-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isVoterListTokenBased: !prev.isVoterListTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isVoterListTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>
                            
                            {premiumSettingsForm.isVoterListTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.voterListTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, voterListTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/voter-list/token"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.voterListApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, voterListApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-xs"
                                placeholder="https://api.provider.com/v1/voter-list/download"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showVoterListApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.voterListApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, voterListApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for Voter List Download"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowVoterListApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showVoterListApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showVoterListApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isVoterListApiActive: premiumSettingsForm.isVoterListApiActive,
                                isVoterListTokenBased: premiumSettingsForm.isVoterListTokenBased,
                                voterListTokenUrl: (premiumSettingsForm.voterListTokenUrl || '').trim(),
                                voterListApiUrl: (premiumSettingsForm.voterListApiUrl || '').trim(),
                                voterListApiKey: (premiumSettingsForm.voterListApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Voter List API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-indigo-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Voter List Settings
                          </button>
                        </div>
                      </div>

                      {/* TIN Certificate API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <h5 className="font-bold text-slate-800">টিন সার্টিফিকেট (TIN Certificate)</h5>
                            <p className="text-[11px] text-slate-500">TIN নম্বর দিয়ে সরাসরি টিন সার্টিফিকেট ও করদাতার তথ্য সংগ্রহ</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isTinCertApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isTinCertApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-orange-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isTinCertApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isTinCertApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-orange-50 rounded-lg border border-orange-100">
                              <span className="text-xs font-bold text-orange-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isTinCertTokenBased ? "bg-orange-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isTinCertTokenBased: !prev.isTinCertTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isTinCertTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>
                            
                            {premiumSettingsForm.isTinCertTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.tinCertTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, tinCertTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/tin/token"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.tinCertApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, tinCertApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all text-xs"
                                placeholder="https://apiprotal.com/api/v1/tin"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showTinCertApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.tinCertApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, tinCertApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for TIN Certificate"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowTinCertApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showTinCertApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showTinCertApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isTinCertApiActive: premiumSettingsForm.isTinCertApiActive,
                                isTinCertTokenBased: premiumSettingsForm.isTinCertTokenBased,
                                tinCertTokenUrl: (premiumSettingsForm.tinCertTokenUrl || '').trim(),
                                tinCertApiUrl: (premiumSettingsForm.tinCertApiUrl || '').trim(),
                                tinCertApiKey: (premiumSettingsForm.tinCertApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'TIN Certificate API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-orange-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-orange-700 transition-all shadow-sm active:scale-95"
                          >
                            Save TIN Certificate Settings
                          </button>
                        </div>
                      </div>

                      {/* NID User Pass Set API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <h5 className="font-bold text-slate-800">NID User Pass Set</h5>
                            <p className="text-[11px] text-slate-500">NID, জন্ম তারিখ এবং সিকিউরিটি টোকেন দিয়ে ইউজার পাসওয়ার্ড সেট API</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNidPassSetApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNidPassSetApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNidPassSetApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isNidPassSetApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-purple-50 rounded-lg border border-purple-100">
                              <span className="text-xs font-bold text-purple-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isNidPassSetTokenBased ? "bg-purple-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isNidPassSetTokenBased: !prev.isNidPassSetTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isNidPassSetTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>
                            
                            {premiumSettingsForm.isNidPassSetTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.nidPassSetTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidPassSetTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.nidPassSetApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidPassSetApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all text-xs"
                                placeholder="https://api.provider.com/v1/nid-pass-set"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showNidPassSetApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.nidPassSetApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidPassSetApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for NID User Pass Set"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowNidPassSetApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showNidPassSetApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showNidPassSetApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isNidPassSetApiActive: premiumSettingsForm.isNidPassSetApiActive,
                                isNidPassSetTokenBased: premiumSettingsForm.isNidPassSetTokenBased,
                                nidPassSetTokenUrl: (premiumSettingsForm.nidPassSetTokenUrl || '').trim(),
                                nidPassSetApiUrl: (premiumSettingsForm.nidPassSetApiUrl || '').trim(),
                                nidPassSetApiKey: (premiumSettingsForm.nidPassSetApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'NID User Pass Set API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-purple-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-purple-700 transition-all shadow-sm active:scale-95"
                          >
                            Save NID User Pass Settings
                          </button>
                        </div>
                      </div>

                      {/* Server Copy Official (NID Verify) API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="font-bold text-slate-800">সার্ভার কপি (Server Copy Official)</h5>
                            <p className="text-[11px] text-slate-500">NID ও জন্ম তারিখ দিয়ে অফিশিয়াল সার্ভার কপি API (/api/v1/nid-verify)</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNidVerifyMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNidVerifyMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNidVerifyMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNidVerifyApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNidVerifyApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-teal-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNidVerifyApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isNidVerifyApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-teal-50 rounded-lg border border-teal-100">
                              <span className="text-xs font-bold text-teal-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isNidVerifyTokenBased ? "bg-teal-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isNidVerifyTokenBased: !prev.isNidVerifyTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isNidVerifyTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isNidVerifyTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.nidVerifyTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidVerifyTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.nidVerifyApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidVerifyApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all text-xs"
                                placeholder="https://apiprotal.com/api/v1/nid-verify"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showNidVerifyApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.nidVerifyApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidVerifyApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for Server Copy (NID Verify)"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowNidVerifyApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showNidVerifyApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showNidVerifyApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isNidVerifyApiActive: premiumSettingsForm.isNidVerifyApiActive,
                                isNidVerifyMaintenance: premiumSettingsForm.isNidVerifyMaintenance,
                                isNidVerifyTokenBased: premiumSettingsForm.isNidVerifyTokenBased,
                                nidVerifyTokenUrl: (premiumSettingsForm.nidVerifyTokenUrl || '').trim(),
                                nidVerifyApiUrl: (premiumSettingsForm.nidVerifyApiUrl || '').trim(),
                                nidVerifyApiKey: (premiumSettingsForm.nidVerifyApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Server Copy (NID Verify) API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-teal-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-teal-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Server Copy (NID Verify) Settings
                          </button>
                        </div>
                      </div>

                      {/* NID to TIN Checker API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="font-bold text-slate-800">NID to TIN Checker</h5>
                            <p className="text-[11px] text-slate-500">NID নম্বর দিয়ে TIN নম্বর ও তথ্য যাচাই API (/api/v1/nidtotinck)</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNidToTinMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNidToTinMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNidToTinMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNidToTinApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNidToTinApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-amber-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNidToTinApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isNidToTinApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-amber-50 rounded-lg border border-amber-100">
                              <span className="text-xs font-bold text-amber-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isNidToTinTokenBased ? "bg-amber-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isNidToTinTokenBased: !prev.isNidToTinTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isNidToTinTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isNidToTinTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.nidToTinTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidToTinTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.nidToTinApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidToTinApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all text-xs"
                                placeholder="https://apiprotal.com/api/v1/nidtotinck"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showNidToTinApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.nidToTinApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nidToTinApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for NID to TIN Checker"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowNidToTinApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showNidToTinApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showNidToTinApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isNidToTinApiActive: premiumSettingsForm.isNidToTinApiActive,
                                isNidToTinMaintenance: premiumSettingsForm.isNidToTinMaintenance,
                                isNidToTinTokenBased: premiumSettingsForm.isNidToTinTokenBased,
                                nidToTinTokenUrl: (premiumSettingsForm.nidToTinTokenUrl || '').trim(),
                                nidToTinApiUrl: (premiumSettingsForm.nidToTinApiUrl || '').trim(),
                                nidToTinApiKey: (premiumSettingsForm.nidToTinApiKey || '').trim().replace(/^(?:x-api-key|api-key|authorization)\s*:\s*/i, '').replace(/^bearer\s+/i, '').replace(/^\??key=/i, '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'NID to TIN Checker API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-amber-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-amber-700 transition-all shadow-sm active:scale-95"
                          >
                            Save NID to TIN Settings
                          </button>
                        </div>
                      </div>

                      {/* Nagad PIN Reset API Settings */}
                      <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="font-bold text-slate-800">নগদ পিন রিসেট (Nagad PIN Reset)</h5>
                            <p className="text-[11px] text-slate-500">১১ ডিজিটের নগদ মোবাইল নম্বর দিয়ে ইনস্ট্যান্ট পিন রিসেট API (/api/v1/nagadpinreset)</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <label className="relative inline-flex items-center cursor-pointer" title="Maintenance Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNagadPinResetMaintenance}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNagadPinResetMaintenance: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-red-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-500"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNagadPinResetMaintenance ? 'Maintenance ON' : 'Maintenance OFF'}
                              </span>
                            </label>
                            <label className="relative inline-flex items-center cursor-pointer" title="API Mode">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={premiumSettingsForm.isNagadPinResetApiActive}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, isNagadPinResetApiActive: e.target.checked })}
                              />
                              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-orange-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-600"></div>
                              <span className="ml-3 text-xs font-medium text-slate-700">
                                {premiumSettingsForm.isNagadPinResetApiActive ? 'API Mode' : 'Manual Mode'}
                              </span>
                            </label>
                          </div>
                        </div>
                        {premiumSettingsForm.isNagadPinResetApiActive && (
                          <div className="space-y-4 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between p-2 bg-orange-50 rounded-lg border border-orange-100">
                              <span className="text-xs font-bold text-orange-700">Token Based Auth</span>
                              <div 
                                className={cn(
                                  "w-10 h-5 rounded-full transition-all relative cursor-pointer",
                                  premiumSettingsForm.isNagadPinResetTokenBased ? "bg-orange-600" : "bg-slate-300"
                                )} 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isNagadPinResetTokenBased: !prev.isNagadPinResetTokenBased }))}
                              >
                                <div className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                                  premiumSettingsForm.isNagadPinResetTokenBased ? "left-5.5" : "left-0.5"
                                )} />
                              </div>
                            </div>

                            {premiumSettingsForm.isNagadPinResetTokenBased && (
                              <div className="space-y-2">
                                <label className="text-sm font-medium text-slate-700">Token URL / Endpoint</label>
                                <input 
                                  type="text"
                                  value={premiumSettingsForm.nagadPinResetTokenUrl || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nagadPinResetTokenUrl: e.target.value })}
                                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all text-xs"
                                  placeholder="https://api.provider.com/v1/login"
                                />
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Endpoint URL</label>
                              <input 
                                type="text"
                                value={premiumSettingsForm.nagadPinResetApiUrl || ''}
                                onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nagadPinResetApiUrl: e.target.value })}
                                className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all text-xs"
                                placeholder="https://apiprotal.com/api/v1/nagadpinreset"
                              />
                            </div>

                            <div className="space-y-2">
                              <label className="text-sm font-medium text-slate-700">API Key / Secret Token</label>
                              <div className="relative">
                                <input 
                                  type={showNagadPinResetApiKey ? "text" : "password"}
                                  autoComplete="off"
                                  value={premiumSettingsForm.nagadPinResetApiKey || ''}
                                  onChange={(e) => setPremiumSettingsForm({ ...premiumSettingsForm, nagadPinResetApiKey: e.target.value })}
                                  className="w-full pl-4 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all font-mono text-xs"
                                  placeholder="Enter API Key for Nagad PIN Reset"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowNagadPinResetApiKey(prev => !prev)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                  title={showNagadPinResetApiKey ? 'Hide API Key' : 'Show API Key'}
                                >
                                  {showNagadPinResetApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateGlobalSettings({
                                isNagadPinResetApiActive: premiumSettingsForm.isNagadPinResetApiActive,
                                isNagadPinResetMaintenance: premiumSettingsForm.isNagadPinResetMaintenance,
                                isNagadPinResetTokenBased: premiumSettingsForm.isNagadPinResetTokenBased,
                                nagadPinResetTokenUrl: (premiumSettingsForm.nagadPinResetTokenUrl || '').trim(),
                                nagadPinResetApiUrl: (premiumSettingsForm.nagadPinResetApiUrl || '').trim(),
                                nagadPinResetApiKey: (premiumSettingsForm.nagadPinResetApiKey || '').trim()
                              });
                              setSuccessMessage({ title: 'Success!', message: 'Nagad PIN Reset API settings saved successfully.' });
                              setShowSuccess(true);
                            }}
                            className="bg-orange-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-orange-700 transition-all shadow-sm active:scale-95"
                          >
                            Save Nagad PIN Reset Settings
                          </button>
                        </div>
                      </div>


                      <p className="text-[10px] text-orange-600 font-medium">
                        * When API Mode is ON, the system will automatically fetch results using the provided API Key. When OFF, orders will be placed manually for admins to process.
                      </p>
                    </div>

                    {/* Specific Service API Toggles */}
                    <div className="p-4 bg-indigo-50 rounded-xl border border-indigo-100 space-y-4">
                      <h4 className="font-bold text-indigo-900 flex items-center gap-2">
                        <Zap className="w-4 h-4" />
                        Special Service API Settings (ড্রাইভ লিংক মোড)
                      </h4>
                      
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-700">স্মার্ট কার্ড অর্ডার</p>
                            <p className="text-[10px] text-slate-500">Enable Drive Link Mode</p>
                          </div>
                          <button 
                            onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isSmartCardApiActive: !prev.isSmartCardApiActive }))}
                            className={cn(
                              "w-full py-1.5 rounded-lg text-[10px] font-bold transition-all",
                              premiumSettingsForm.isSmartCardApiActive ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-600"
                            )}
                          >
                            {premiumSettingsForm.isSmartCardApiActive ? 'API Mode ON' : 'Manual Mode'}
                          </button>
                        </div>

                        <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-700">নিকানাম ফর্ম</p>
                            <p className="text-[10px] text-slate-500">Enable Drive Link Mode</p>
                          </div>
                          <button 
                            onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isNicknameApiActive: !prev.isNicknameApiActive }))}
                            className={cn(
                              "w-full py-1.5 rounded-lg text-[10px] font-bold transition-all",
                              premiumSettingsForm.isNicknameApiActive ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-600"
                            )}
                          >
                            {premiumSettingsForm.isNicknameApiActive ? 'API Mode ON' : 'Manual Mode'}
                          </button>
                        </div>

                        <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-700">টিকা কার্ড ভেক্টর</p>
                            <p className="text-[10px] text-slate-500">Enable Drive Link Mode</p>
                          </div>
                          <button 
                            onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isVaccineCardApiActive: !prev.isVaccineCardApiActive }))}
                            className={cn(
                              "w-full py-1.5 rounded-lg text-[10px] font-bold transition-all",
                              premiumSettingsForm.isVaccineCardApiActive ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-600"
                            )}
                          >
                            {premiumSettingsForm.isVaccineCardApiActive ? 'API Mode ON' : 'Manual Mode'}
                          </button>
                        </div>

                        <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-700">পিএসসি সার্টিফিকেট</p>
                            <p className="text-[10px] text-slate-500">Enable Drive Link Mode</p>
                          </div>
                          <button 
                            onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isPscVectorApiActive: !prev.isPscVectorApiActive }))}
                            className={cn(
                              "w-full py-1.5 rounded-lg text-[10px] font-bold transition-all",
                              premiumSettingsForm.isPscVectorApiActive ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-600"
                            )}
                          >
                            {premiumSettingsForm.isPscVectorApiActive ? 'API Mode ON' : 'Manual Mode'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Global Settings Card */}

                      {/* Notification Settings (Telegram & WhatsApp) */}
                      <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-4">
                        <h4 className="font-bold text-indigo-900 flex items-center gap-2">
                          <Bell className="w-4 h-4" />
                          অটোমেটিক নোটিফিকেশন সেটিংস (Telegram & WhatsApp)
                        </h4>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
                              <div>
                                <p className="text-xs font-bold text-slate-700">Telegram Notification</p>
                                <p className="text-[10px] text-slate-500">অর্ডার হলে টেলিগ্রামে মেসেজ যাবে</p>
                              </div>
                              <button 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isTelegramNotifyActive: !prev.isTelegramNotifyActive }))}
                                className={cn(
                                  "w-12 h-6 rounded-full transition-all relative",
                                  premiumSettingsForm.isTelegramNotifyActive ? "bg-indigo-600" : "bg-slate-300"
                                )}
                              >
                                <div className={cn(
                                  "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                                  premiumSettingsForm.isTelegramNotifyActive ? "left-7" : "left-1"
                                )} />
                              </button>
                            </div>
                            
                            {premiumSettingsForm.isTelegramNotifyActive && (
                              <div className="space-y-3">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Telegram Bot Token</label>
                                  <input 
                                    type="text"
                                    value={premiumSettingsForm.telegramBotToken}
                                    onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, telegramBotToken: e.target.value }))}
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                    placeholder="Enter Bot Token..."
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Telegram Chat ID</label>
                                  <input 
                                    type="text"
                                    value={premiumSettingsForm.telegramChatId}
                                    onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, telegramChatId: e.target.value }))}
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                    placeholder="Enter Chat ID..."
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="space-y-4">
                            <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
                              <div>
                                <p className="text-xs font-bold text-slate-700">WhatsApp Notification</p>
                                <p className="text-[10px] text-slate-500">অর্ডার হলে হোয়াটসঅ্যাপে মেসেজ যাবে</p>
                              </div>
                              <button 
                                onClick={() => setPremiumSettingsForm(prev => ({ ...prev, isWhatsappNotifyActive: !prev.isWhatsappNotifyActive }))}
                                className={cn(
                                  "w-12 h-6 rounded-full transition-all relative",
                                  premiumSettingsForm.isWhatsappNotifyActive ? "bg-emerald-600" : "bg-slate-300"
                                )}
                              >
                                <div className={cn(
                                  "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                                  premiumSettingsForm.isWhatsappNotifyActive ? "left-7" : "left-1"
                                )} />
                              </button>
                            </div>
                            
                            {premiumSettingsForm.isWhatsappNotifyActive && (
                              <div className="space-y-3">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Admin WhatsApp Number</label>
                                  <input 
                                    type="text"
                                    value={premiumSettingsForm.whatsappNotifyNumber}
                                    onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, whatsappNotifyNumber: e.target.value }))}
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                                    placeholder="e.g. 88017XXXXXXXX"
                                  />
                                </div>
                                <p className="text-[9px] text-slate-500 italic">* হোয়াটসঅ্যাপ নোটিফিকেশনের জন্য আপনার এপিআই গেটওয়ে কনফিগার থাকতে হবে।</p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* User Notice / Marquee Setting */}
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mt-6">
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                            <Megaphone className="w-4 h-4 text-indigo-500" />
                            User Panel Notice (Marquee)
                          </label>
                          <textarea 
                            value={premiumSettingsForm.marqueeText}
                            onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, marqueeText: e.target.value }))}
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500 min-h-[100px]"
                            placeholder="Enter scrolling notice text here..."
                          />
                          <p className="text-[10px] text-slate-500 font-medium">ইউজার প্যানেলের উপরে স্ক্রলিং নোটিশ হিসেবে এটি দেখাবে।</p>
                        </div>

                        <div className="space-y-2 mt-4 pt-4 border-t border-slate-200">
                          <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                            <MessageSquare className="w-4 h-4 text-emerald-500" />
                            অ্যাকাউন্ট এপ্রুভাল কাস্টম মেসেজ নোট (Custom Approval Note)
                          </label>
                          <textarea 
                            value={premiumSettingsForm.approvalCustomMessage || ''}
                            onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, approvalCustomMessage: e.target.value }))}
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500 min-h-[90px]"
                            placeholder="যেমন: আমাদের টেলিগ্রাম গ্রুপে জয়েন করুন: https://t.me/... বা জরুরি নির্দেশিকা..."
                          />
                          <p className="text-[10px] text-slate-500 font-medium">ইউজার এপ্রুভ করার সময় হোয়াটসঅ্যাপে পাঠানো কনফার্মেশন মেসেজের শেষে এই অতিরিক্ত তথ্য বা নোট স্বয়ংক্রিয়ভাবে যুক্ত হবে।</p>
                        </div>
                        
                        <div className="space-y-2 bg-amber-50 p-4 rounded-xl border border-amber-100">
                          <label className="text-sm font-bold text-amber-800 flex items-center gap-2">
                            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" xmlns="http://www.w3.org/2000/svg">
                              <path d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993.0004.5511-.4482.9997-.9993.9997zm-11.046 0c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993.0004.5511-.4482.9997-.9993.9997zm11.4045-6.02l1.9973-3.4592a.415.415 0 0 0-.1521-.5676.416.416 0 0 0-.5684.1521l-2.022 3.503C15.6982 8.3248 13.9168 7.95 12 7.95s-3.6982.3748-5.1363.9997L4.8417 5.4468a.4173.4173 0 0 0-.5684-.1521.4155.4155 0 0 0-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3432-4.1021-2.6889-7.5743-6.1185-9.4396z"/>
                            </svg>
                            Android App Download Link
                          </label>
                          <input 
                            type="text"
                            value={premiumSettingsForm.apkLink || ''}
                            onChange={(e) => setPremiumSettingsForm(prev => ({ ...prev, apkLink: e.target.value }))}
                            className="w-full px-4 py-3 bg-white border border-amber-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-amber-500"
                            placeholder="https://example.com/app.apk"
                          />
                          <p className="text-[10px] text-amber-700 font-medium">ইউজার প্যানেলে অ্যান্ড্রয়েড অ্যাপ ডাউনলোডের জন্য এই লিংকটি ব্যবহৃত হবে। খালি রাখা হলে ডিফল্ট /app.apk ব্যবহার হবে।</p>
                        </div>
                      </div>

                    {/* Developer API Documentation */}
                    <div className="p-4 bg-slate-900 rounded-xl border border-slate-800 space-y-4 mt-6">
                      <h4 className="font-bold text-white flex items-center gap-2">
                        <Zap className="w-4 h-4 text-indigo-400" />
                        Developer API Documentation (আপনার এপিআই তথ্য)
                      </h4>
                      
                      <div className="space-y-4">
                        <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700">
                          <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1">Base URL</p>
                          <div className="flex items-center justify-between gap-2">
                            <code className="text-xs text-slate-300 font-mono break-all">{window.location.origin}</code>
                            <button 
                              onClick={() => {
                                navigator.clipboard.writeText(window.location.origin);
                                alert('Base URL copied!');
                              }}
                              className="p-1 hover:bg-slate-700 rounded text-slate-400 transition-colors"
                            >
                              <Download className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700">
                            <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider mb-1">Place Order</p>
                            <code className="text-[10px] text-slate-300 font-mono">POST /api/v1/order</code>
                          </div>
                          <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700">
                            <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-1">Check Balance</p>
                            <code className="text-[10px] text-slate-300 font-mono">GET /api/v1/balance</code>
                          </div>
                        </div>

                        <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700">
                          <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1">Required Headers</p>
                          <code className="text-[10px] text-slate-300 font-mono block">x-api-key: [USER_API_KEY]</code>
                          <code className="text-[10px] text-slate-300 font-mono block">Content-Type: application/json</code>
                        </div>

                        <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700">
                          <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1">Example Body (Order)</p>
                          <pre className="text-[10px] text-slate-400 font-mono overflow-x-auto">
{`{
  "serviceId": 1,
  "data": "NID: 1234567890\\nDOB: 1990-01-01"
}`}
                          </pre>
                        </div>
                      </div>
                      
                      <p className="text-[10px] text-slate-500 italic">
                        * রিসেলারদের আপনার এপিআই দিতে চাইলে তাদের প্রোফাইল থেকে এপিআই কি জেনারেট করে দিন।
                      </p>
                    </div>

                    <div className="pt-4">
                      <button 
                        onClick={async () => {
                          await updateGlobalSettings({
                            premiumUnlockFee: premiumSettingsForm.premiumUnlockFee,
                            isPremiumFeatureActive: premiumSettingsForm.isPremiumFeatureActive,
                            isServiceManagementActive: premiumSettingsForm.isServiceManagementActive,
                            isPremiumFreeForEveryone: premiumSettingsForm.isPremiumFreeForEveryone,
                            bkashNumber: premiumSettingsForm.bkashNumber,
                            nagadNumber: premiumSettingsForm.nagadNumber,
                            rocketNumber: premiumSettingsForm.rocketNumber,
                            minRechargeAmount: Math.max(1, Number(premiumSettingsForm.minRechargeAmount) || 200),
                            whatsappGroupLink: premiumSettingsForm.whatsappGroupLink,
                            whatsappSupportNumber: premiumSettingsForm.whatsappSupportNumber,
                            smsGatewayToken: premiumSettingsForm.smsGatewayToken,
                            isSmsNotifyActive: premiumSettingsForm.isSmsNotifyActive,
                            adminPhoneNumber: premiumSettingsForm.adminPhoneNumber,
                            porichoyApiKey: premiumSettingsForm.porichoyApiKey,
                            enkimaaApiKey: premiumSettingsForm.enkimaaApiKey,
                            isAutoSignApiActive: premiumSettingsForm.isAutoSignApiActive,
                            autoSignApiKey: premiumSettingsForm.autoSignApiKey,
                            isInfoVerifyApiActive: premiumSettingsForm.isInfoVerifyApiActive,
                            infoVerifyApiKey: (premiumSettingsForm.infoVerifyApiKey || '').trim(),
                            infoVerifyApiUrl: (premiumSettingsForm.infoVerifyApiUrl || '').trim(),
                            isServerCopyApiActive: premiumSettingsForm.isServerCopyApiActive,
                            serverCopyApiKey: (premiumSettingsForm.serverCopyApiKey || '').trim(),
                            serverCopyApiUrl: (premiumSettingsForm.serverCopyApiUrl || '').trim(),
                            isAutoNidApiActive: premiumSettingsForm.isAutoNidApiActive,
                            autoNidApiKey: (premiumSettingsForm.autoNidApiKey || '').trim(),
                            autoNidApiUrl: (premiumSettingsForm.autoNidApiUrl || '').trim(),
                            isAutoSignMaintenance: premiumSettingsForm.isAutoSignMaintenance,
                            isInfoVerifyMaintenance: premiumSettingsForm.isInfoVerifyMaintenance,
                            isServerCopyMaintenance: premiumSettingsForm.isServerCopyMaintenance,
                            isAutoNidMaintenance: premiumSettingsForm.isAutoNidMaintenance,
                            isApiResellingActive: premiumSettingsForm.isApiResellingActive,
                            providerApiUrl: premiumSettingsForm.providerApiUrl,
                            providerApiKey: premiumSettingsForm.providerApiKey,
                            markupType: premiumSettingsForm.markupType,
                            markupValue: premiumSettingsForm.markupValue,
                            isSmartCardApiActive: premiumSettingsForm.isSmartCardApiActive,
                            isNicknameApiActive: premiumSettingsForm.isNicknameApiActive,
                            isVaccineCardApiActive: premiumSettingsForm.isVaccineCardApiActive,
                            isPscVectorApiActive: premiumSettingsForm.isPscVectorApiActive,
                            isAutoSignTokenBased: premiumSettingsForm.isAutoSignTokenBased,
                            autoSignTokenUrl: premiumSettingsForm.autoSignTokenUrl,
                            isInfoVerifyTokenBased: premiumSettingsForm.isInfoVerifyTokenBased,
                            infoVerifyTokenUrl: (premiumSettingsForm.infoVerifyTokenUrl || '').trim(),
                            isServerCopyTokenBased: premiumSettingsForm.isServerCopyTokenBased,
                            serverCopyTokenUrl: premiumSettingsForm.serverCopyTokenUrl,
                            isAutoNidTokenBased: premiumSettingsForm.isAutoNidTokenBased,
                            autoNidTokenUrl: premiumSettingsForm.autoNidTokenUrl,
                            isSmartVoterApiActive: premiumSettingsForm.isSmartVoterApiActive,
                            smartVoterApiKey: premiumSettingsForm.smartVoterApiKey,
                            isSmartVoterTokenBased: premiumSettingsForm.isSmartVoterTokenBased,
                            smartVoterTokenUrl: premiumSettingsForm.smartVoterTokenUrl,
                            isVoterListApiActive: premiumSettingsForm.isVoterListApiActive,
                            voterListApiKey: premiumSettingsForm.voterListApiKey,
                            voterListApiUrl: premiumSettingsForm.voterListApiUrl,
                            isVoterListTokenBased: premiumSettingsForm.isVoterListTokenBased,
                            voterListTokenUrl: premiumSettingsForm.voterListTokenUrl,
                            isTinCertApiActive: premiumSettingsForm.isTinCertApiActive,
                            tinCertApiKey: (premiumSettingsForm.tinCertApiKey || '').trim(),
                            tinCertApiUrl: (premiumSettingsForm.tinCertApiUrl || '').trim(),
                            isTinCertTokenBased: premiumSettingsForm.isTinCertTokenBased,
                            tinCertTokenUrl: (premiumSettingsForm.tinCertTokenUrl || '').trim(),
                            isNidPassSetApiActive: premiumSettingsForm.isNidPassSetApiActive,
                            nidPassSetApiKey: (premiumSettingsForm.nidPassSetApiKey || '').trim(),
                            nidPassSetApiUrl: (premiumSettingsForm.nidPassSetApiUrl || '').trim(),
                            isNidPassSetTokenBased: premiumSettingsForm.isNidPassSetTokenBased,
                            nidPassSetTokenUrl: (premiumSettingsForm.nidPassSetTokenUrl || '').trim(),
                            isNidVerifyApiActive: premiumSettingsForm.isNidVerifyApiActive,
                            nidVerifyApiKey: (premiumSettingsForm.nidVerifyApiKey || '').trim(),
                            nidVerifyApiUrl: (premiumSettingsForm.nidVerifyApiUrl || '').trim(),
                            isNidVerifyTokenBased: premiumSettingsForm.isNidVerifyTokenBased,
                            nidVerifyTokenUrl: (premiumSettingsForm.nidVerifyTokenUrl || '').trim(),
                            isNidVerifyMaintenance: premiumSettingsForm.isNidVerifyMaintenance,
                            isNidToTinApiActive: premiumSettingsForm.isNidToTinApiActive,
                            nidToTinApiKey: (premiumSettingsForm.nidToTinApiKey || '').trim().replace(/^(?:x-api-key|api-key|authorization)\s*:\s*/i, '').replace(/^bearer\s+/i, '').replace(/^\??key=/i, '').trim(),
                            nidToTinApiUrl: (premiumSettingsForm.nidToTinApiUrl || '').trim(),
                            isNidToTinTokenBased: premiumSettingsForm.isNidToTinTokenBased,
                            nidToTinTokenUrl: (premiumSettingsForm.nidToTinTokenUrl || '').trim(),
                            isNidToTinMaintenance: premiumSettingsForm.isNidToTinMaintenance,
                            isNagadPinResetApiActive: premiumSettingsForm.isNagadPinResetApiActive,
                            nagadPinResetApiKey: (premiumSettingsForm.nagadPinResetApiKey || '').trim(),
                            nagadPinResetApiUrl: (premiumSettingsForm.nagadPinResetApiUrl || '').trim(),
                            isNagadPinResetTokenBased: premiumSettingsForm.isNagadPinResetTokenBased,
                            nagadPinResetTokenUrl: (premiumSettingsForm.nagadPinResetTokenUrl || '').trim(),
                            isNagadPinResetMaintenance: premiumSettingsForm.isNagadPinResetMaintenance,
                            telegramBotToken: premiumSettingsForm.telegramBotToken,
                            telegramChatId: premiumSettingsForm.telegramChatId,
                            whatsappNotifyNumber: premiumSettingsForm.whatsappNotifyNumber,
                            isTelegramNotifyActive: premiumSettingsForm.isTelegramNotifyActive,
                            isWhatsappNotifyActive: premiumSettingsForm.isWhatsappNotifyActive,
                            marqueeText: premiumSettingsForm.marqueeText || '',
                            approvalCustomMessage: premiumSettingsForm.approvalCustomMessage || '',
                            categories: premiumSettingsForm.categories || [],
                            apkLink: premiumSettingsForm.apkLink || '',
                            siteName: premiumSettingsForm.siteName || 'All Services',
                            siteDescription: premiumSettingsForm.siteDescription || 'PLATFORM',
                            logoUrl: premiumSettingsForm.logoUrl || '',
                            blacklistedNumbers: premiumSettingsForm.blacklistedNumbers || [],
                            blockGovtSeries: premiumSettingsForm.blockGovtSeries ?? true,
                            isRateGuardActive: premiumSettingsForm.isRateGuardActive ?? true,
                            isAutoPauseOnLoss: Boolean(premiumSettingsForm.isAutoPauseOnLoss),
                            isRateAlertAudioEnabled: premiumSettingsForm.isRateAlertAudioEnabled ?? true,
                            minProfitMargin: Math.max(0, Number(premiumSettingsForm.minProfitMargin) || 0),
                            providerCatalogUrl: (premiumSettingsForm.providerCatalogUrl || 'https://apiprotal.com').trim(),
                            providerRateConfigs: activeRateConfigs
                          });
                          setSuccessMessage({ title: 'Success!', message: 'Global settings updated successfully.' });
                          setShowSuccess(true);
                        }}
                        className="bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
                      >
                        Save Settings
                      </button>
                    </div>

                    {/* Blacklist & Govt Anti-Surveillance Settings */}
                    <div className="mt-8 pt-8 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="w-5 h-5 text-rose-600" />
                          <h3 className="text-lg font-bold text-slate-900 font-bangla">ব্লকলিস্ট ও প্রশাসন সিকিউরিটি ফিল্টার</h3>
                        </div>
                        <span className="text-xs font-mono font-bold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                          {premiumSettingsForm.blacklistedNumbers?.length || 0} টি নম্বর নিষিদ্ধ
                        </span>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 flex items-start justify-between gap-4">
                          <div className="space-y-1">
                            <h4 className="text-sm font-bold text-slate-900 font-bangla flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-amber-700" />
                              প্রশাসন ও পুলিশ অফিশিয়াল CUG কোটা সিরিজ স্বয়ংক্রিয় ব্লক
                            </h4>
                            <p className="text-xs text-slate-600 font-bangla">
                              চালু থাকলে পুলিশ (০১৩২০, ০১৩২১, ০১৭১৩৩৭-৩৯), র‍্যাব (০১৭৭৭৭), বিজিবি/সেনাবাহিনী (০১৭৬৯, ০১৭৬৭, ০১৭৬৮), মন্ত্রণালয় ও সরকারি টেলিটক (০১৫৫০, ০১৫৫২, ০১৫৫৩, ০১৫৫৪) ইত্যাদি সকল প্রশাসনিক সিরিজ দিয়ে কেউ রেজিস্ট্রেশন করতে পারবে না।
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPremiumSettingsForm(prev => ({ ...prev, blockGovtSeries: !prev.blockGovtSeries }))}
                            className={cn(
                              "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                              premiumSettingsForm.blockGovtSeries !== false ? "bg-emerald-600" : "bg-slate-300"
                            )}
                          >
                            <span
                              className={cn(
                                "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                                premiumSettingsForm.blockGovtSeries !== false ? "translate-x-5" : "translate-x-0"
                              )}
                            />
                          </button>
                        </div>

                        {/* Add custom blacklist */}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="সন্দেহজনক মোবাইল নম্বর লিখুন (যেমন: 017xxxxxxxx)..."
                            value={newBlacklistInput}
                            onChange={(e) => setNewBlacklistInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddBlacklist();
                              }
                            }}
                            className="flex-1 px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-rose-500 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddBlacklist()}
                            className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700 transition-colors shadow-sm flex items-center gap-1.5"
                          >
                            <Plus className="w-4 h-4" />
                            <span>ব্লকলিস্টে যোগ করুন</span>
                          </button>
                        </div>

                        {/* Badges of current blacklisted numbers */}
                        <div className="flex flex-wrap gap-2 pt-1">
                          {(premiumSettingsForm.blacklistedNumbers || []).map((num, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-mono font-semibold border border-slate-200 hover:border-rose-300 transition-all"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                              {num}
                              <button
                                type="button"
                                onClick={() => handleRemoveBlacklist(num)}
                                className="text-slate-400 hover:text-rose-600 ml-1"
                                title="সরান"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="mt-8 pt-8 border-t border-slate-200">
                      <h3 className="text-lg font-bold text-slate-900 mb-4">Manage Categories</h3>
                      <div className="space-y-4">
                        {premiumSettingsForm.categories?.map((cat, index) => (
                          <div key={index} className="flex gap-2">
                            <input
                              type="text"
                              value={cat}
                              onChange={(e) => {
                                const newCategories = [...(premiumSettingsForm.categories || [])];
                                newCategories[index] = e.target.value;
                                setPremiumSettingsForm(prev => ({ ...prev, categories: newCategories }));
                              }}
                              className="flex-1 px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              onClick={() => {
                                const newCategories = premiumSettingsForm.categories?.filter((_, i) => i !== index);
                                setPremiumSettingsForm(prev => ({ ...prev, categories: newCategories }));
                              }}
                              className="px-4 py-2 bg-red-100 text-red-600 rounded-xl font-bold"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                        <button
                          onClick={() => {
                            setPremiumSettingsForm(prev => ({ ...prev, categories: [...(prev.categories || []), 'New Category'] }));
                          }}
                          className="px-4 py-2 bg-indigo-100 text-indigo-700 rounded-xl font-bold w-full"
                        >
                          Add Category
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        {/* Notification Modal */}
        <AnimatePresence>
          {notificationModalOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setNotificationModalOpen(null)}
                className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
              />
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center">
                      <Megaphone className="w-5 h-5 text-indigo-600" />
                    </div>
                    <div>
                      <h3 className="font-bold text-lg">Send Notification</h3>
                      <p className="text-xs text-slate-500">
                        {notificationModalOpen === 'all' ? 'Broadcasting to all users' : 
                         notificationModalOpen === 'selected' ? `Broadcasting to ${selectedUserIds.length} selected users` :
                         `Sending to ${notificationModalOpen.displayName}`}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => setNotificationModalOpen(null)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="p-8 space-y-6">
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-sm font-bold text-slate-700 uppercase tracking-wider">Subject</label>
                      <input 
                        type="text"
                        value={notificationSubject}
                        onChange={(e) => setNotificationSubject(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                        placeholder="Enter subject..."
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-bold text-slate-700 uppercase tracking-wider">Message</label>
                      <textarea 
                        rows={5}
                        value={notificationMessage}
                        onChange={(e) => setNotificationMessage(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none"
                        placeholder="Type your message here..."
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
                    <button 
                      onClick={() => handleSendNotification('whatsapp', notificationModalOpen)}
                      className="flex flex-col items-center gap-2 p-4 bg-emerald-50 border border-emerald-100 rounded-2xl hover:bg-emerald-100 transition-all group"
                    >
                      <div className="w-10 h-10 sm:w-12 sm:h-12 bg-emerald-500 text-white rounded-full flex items-center justify-center shadow-lg shadow-emerald-500/20 group-hover:scale-110 transition-transform">
                        <MessageSquare className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div className="text-center">
                        <p className="font-bold text-emerald-900 text-[10px] sm:text-xs">WhatsApp</p>
                        <p className="text-[8px] text-emerald-600 font-medium">Remote App</p>
                      </div>
                    </button>
                    <button 
                      onClick={() => handleSendNotification('gmail', notificationModalOpen)}
                      className="flex flex-col items-center gap-2 p-4 bg-red-50 border border-red-100 rounded-2xl hover:bg-red-100 transition-all group"
                    >
                      <div className="w-10 h-10 sm:w-12 sm:h-12 bg-red-500 text-white rounded-full flex items-center justify-center shadow-lg shadow-red-500/20 group-hover:scale-110 transition-transform">
                        <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div className="text-center">
                        <p className="font-bold text-red-900 text-[10px] sm:text-xs">Gmail (Web)</p>
                        <p className="text-[8px] text-red-600 font-medium">Browser Tab</p>
                      </div>
                    </button>
                    <button 
                      onClick={() => handleSendNotification('email', notificationModalOpen)}
                      className="flex flex-col items-center gap-2 p-4 bg-indigo-50 border border-indigo-100 rounded-2xl hover:bg-indigo-100 transition-all group"
                    >
                      <div className="w-10 h-10 sm:w-12 sm:h-12 bg-indigo-600 text-white rounded-full flex items-center justify-center shadow-lg shadow-indigo-500/20 group-hover:scale-110 transition-transform">
                        <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div className="text-center">
                        <p className="font-bold text-indigo-900 text-[10px] sm:text-xs">Default Mail</p>
                        <p className="text-[8px] text-indigo-600 font-medium">Mailto Link</p>
                      </div>
                    </button>
                    <button 
                      onClick={() => handleSendNotification('server-email', notificationModalOpen)}
                      className="flex flex-col items-center gap-2 p-4 bg-slate-100 border border-slate-200 rounded-2xl hover:bg-slate-200 transition-all group"
                    >
                      <div className="w-10 h-10 sm:w-12 sm:h-12 bg-slate-700 text-white rounded-full flex items-center justify-center shadow-lg shadow-slate-500/20 group-hover:scale-110 transition-transform">
                        <Send className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div className="text-center">
                        <p className="font-bold text-slate-900 text-[10px] sm:text-xs">Server Email</p>
                        <p className="text-[8px] text-slate-500 font-medium">Direct SMTP</p>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 border-t border-slate-100 text-center">
                  <p className="text-[10px] text-slate-400 font-medium">
                    Note: Server Email uses secure.node.admin@gmail.com and sends in the background.
                  </p>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
        {/* Global Floating Side Scroll Dock (Always accessible for easy scrolling on right side) */}
        <div className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-[45] flex flex-col items-center gap-1.5 bg-white/95 backdrop-blur-md p-1.5 rounded-2xl border border-slate-200 shadow-2xl shadow-slate-900/15">
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 rotate-90 my-2 select-none">
            SCROLL
          </span>
          <button
            type="button"
            onClick={() => scrollToEdge('top')}
            className="w-9 h-9 bg-slate-100 hover:bg-indigo-600 text-slate-600 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="একদম উপরে যান (Top)"
          >
            <ChevronsUp className="w-4 h-4 group-hover:-translate-y-0.5 transition-transform" />
          </button>
          <button
            type="button"
            onClick={() => scrollVertical('up')}
            className="w-9 h-9 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="উপরে যান (Scroll Up)"
          >
            <ChevronUp className="w-4 h-4 group-hover:-translate-y-0.5 transition-transform" />
          </button>
          <div className="w-6 h-px bg-slate-200 my-0.5" />
          <button
            type="button"
            onClick={() => scrollVertical('down')}
            className="w-9 h-9 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="নিচে যান (Scroll Down)"
          >
            <ChevronDown className="w-4 h-4 group-hover:translate-y-0.5 transition-transform" />
          </button>
          <button
            type="button"
            onClick={() => scrollToEdge('bottom')}
            className="w-9 h-9 bg-slate-100 hover:bg-indigo-600 text-slate-600 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="একদম নিচে যান (Bottom)"
          >
            <ChevronsDown className="w-4 h-4 group-hover:translate-y-0.5 transition-transform" />
          </button>
          <div className="w-6 h-px bg-slate-200 my-0.5" />
          <button
            type="button"
            onClick={() => scrollActiveTable('left')}
            className="w-9 h-9 bg-slate-50 hover:bg-indigo-600 text-slate-500 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="টেবিল বামে স্ক্রোল (Table Left)"
          >
            <ChevronLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          </button>
          <button
            type="button"
            onClick={() => scrollActiveTable('right')}
            className="w-9 h-9 bg-slate-50 hover:bg-indigo-600 text-slate-500 hover:text-white rounded-xl transition-all active:scale-90 flex items-center justify-center cursor-pointer shadow-sm group"
            title="টেবিল ডানে স্ক্রোল (Table Right)"
          >
            <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </button>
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
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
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

      {/* Complete Order Modal */}
      <AnimatePresence>
        {completingOrder && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCompletingOrder(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xl font-bold text-slate-900">অর্ডার সম্পন্ন করুন</h3>
                <button onClick={() => setCompletingOrder(null)} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              
              <div className="p-6 space-y-6">
                <div className="space-y-4">
                  {/* Import from Completed Order */}
                  <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl">
                    <label className="text-xs font-bold text-indigo-700 uppercase mb-2 block">Import Result from Completed Order</label>
                    <select
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-sm"
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        if (!selectedId) return;
                        const completedOrder = orders.find(o => o.id === selectedId);
                        if (completedOrder) {
                          setSuccessLinkInput(completedOrder.successLink || '');
                          if (completedOrder.resultFile) {
                              setResultFile(completedOrder.resultFile);
                              // Assuming result file might need to be treated as a string or obj
                              setOrderResultFileObj({ name: 'Imported File', size: 0 } as any); 
                          }
                          setAdminNote(`Imported data from completed order ${completedOrder.id}`);
                        }
                      }}
                    >
                      <option value="">Select a completed order...</option>
                      {orders
                        .filter(o => o.status === 'completed')
                        .slice(0, 10)
                        .map(o => (
                          <option key={o.id} value={o.id}>{o.serviceTitle} ({o.userEmail})</option>
                        ))}
                    </select>
                  </div>

                  <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                    <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1">Service Title</p>
                    <p className="text-sm font-bold text-indigo-900">{completingOrder.serviceTitle}</p>
                    <p className="text-[10px] text-slate-500 mt-1">User: {completingOrder.userEmail}</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-bold text-slate-700">Admin Note (গোপন নোট)</label>
                    <textarea 
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all min-h-[80px]"
                      placeholder="Enter status update details..."
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-bold text-slate-700">Success Link (ফলাফল লিঙ্ক - ঐচ্ছিক)</label>
                    <input 
                      type="url"
                      value={successLinkInput}
                      onChange={(e) => setSuccessLinkInput(e.target.value)}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      placeholder="https://drive.google.com/..."
                    />
                  </div>
                </div>

                {/* One-Time Download Security Option */}
                <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-300/40 text-amber-700 flex items-center justify-center font-bold flex-shrink-0">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">One-Time Download Limit</span>
                        <span className="text-[10px] bg-amber-200 text-amber-800 font-bold px-2 py-0.5 rounded-full">১ বার ডাউনলোড</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        ইউজার লিঙ্ক বা ফাইলটি <strong>শুধুমাত্র ১ বার</strong> ব্যবহার করতে পারবে। ১ম বার ব্যবহারের পর লিঙ্কটি স্বয়ংক্রিয়ভাবে লক হয়ে যাবে।
                      </p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
                    <input 
                      type="checkbox" 
                      checked={isOneTimeDownload} 
                      onChange={(e) => setIsOneTimeDownload(e.target.checked)} 
                      className="sr-only peer" 
                    />
                    <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                  </label>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">ফলাফল ফাইল আপলোড (ঐচ্ছিক)</label>
                  <div className="relative group block w-full">
                    <div className={cn(
                      "border-2 border-dashed rounded-2xl p-8 text-center transition-all relative overflow-hidden",
                      resultFile ? "border-emerald-500 bg-emerald-50" : "border-slate-200 group-hover:border-indigo-500 group-hover:bg-indigo-50",
                      orderResultUploadStatus.includes('হচ্ছে...') && "animate-pulse border-amber-300 bg-amber-50"
                    )}>
                      {resultFile || orderResultFileObj ? (
                        <div className="flex flex-col items-center gap-2">
                          <CheckCircle className="w-10 h-10 text-emerald-500" />
                          <p className="text-sm font-bold text-emerald-700">ফাইল যোগ করা হয়েছে</p>
                          <p className="text-[11px] font-medium text-slate-600 bg-white px-3 py-1 rounded-lg border border-slate-200 max-w-[280px] truncate">
                            {orderResultFileObj?.name || 'ফাইল প্রস্তুত'} {orderResultFileObj ? `(${(orderResultFileObj.size / (1024 * 1024)).toFixed(2)} MB)` : ''}
                          </p>
                          {orderResultUploadStatus && (
                            <p className={cn("text-xs font-semibold px-2 py-0.5 rounded", orderResultUploadStatus.includes('Error') ? "text-red-600 bg-red-50" : "text-indigo-600 bg-indigo-50")}>
                              {orderResultUploadStatus}
                            </p>
                          )}
                          <button 
                            type="button" 
                            onClick={(e) => { 
                              e.preventDefault(); 
                              setResultFile(null);
                              setOrderResultFileObj(null);
                              setOrderResultUploadStatus('');
                            }} 
                            className="mt-2 text-xs font-bold px-3 py-1.5 bg-red-100 text-red-600 rounded-full hover:bg-red-200 transition-colors z-20 relative cursor-pointer"
                          >
                            Remove File
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2">
                          <FileUp className={cn("w-10 h-10", orderResultUploadStatus.includes('Error') ? "text-red-400" : "text-slate-400 group-hover:text-indigo-500")} />
                          <p className={cn("text-sm font-bold", orderResultUploadStatus.includes('Error') ? "text-red-600" : "text-slate-700")}>
                            {orderResultUploadStatus || 'ফাইল নির্বাচন করুন'}
                          </p>
                          <p className="text-xs text-slate-400">PDF, JPG, PNG, Doc, Docx, Xls, Xlsx or ZIP (Max 300MB)</p>
                        </div>
                      )}
                      
                      <input 
                        type="file" 
                        onChange={handleFileChange}
                        className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer"
                        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.rar,application/zip,application/x-zip-compressed,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex gap-4">
                  <button 
                    onClick={() => {
                      setCompletingOrder(null);
                      setResultFile(null);
                      setOrderResultFileObj(null);
                      setOrderResultUploadStatus('');
                    }}
                    className="flex-1 px-6 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl hover:bg-slate-200 transition-all disabled:opacity-50"
                    disabled={isProcessing}
                  >
                    বাতিল করুন
                  </button>
                  <button 
                    onClick={handleCompleteOrder}
                    disabled={isProcessing || orderResultUploadStatus.includes('হচ্ছে...')}
                    className="flex-1 px-6 py-3 bg-emerald-600 text-white font-bold rounded-2xl hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 disabled:opacity-75"
                  >
                    {isProcessing || orderResultUploadStatus.includes('হচ্ছে...') ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        {orderResultUploadStatus || 'একটু অপেক্ষা করুন...'}
                      </>
                    ) : (
                      'অর্ডার সম্পন্ন করুন'
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Forward Result Modal */}
      <AnimatePresence>
        {forwardOrder && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setForwardOrder(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xl font-bold text-slate-900">Forward Result to Order</h3>
                <button onClick={() => setForwardOrder(null)} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              
              <div className="p-6 space-y-4">
                <p className="text-sm text-slate-600">Select a pending order to forward the result of <strong>{forwardOrder.serviceTitle}</strong>:</p>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {confirmForward ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-center space-y-4">
                      <p className="text-sm font-bold text-slate-900">Are you sure you want to forward the result to <strong>{confirmForward.serviceTitle}</strong> ({confirmForward.userEmail})?</p>
                      <div className="flex gap-2">
                        <button 
                          onClick={() => setConfirmForward(null)}
                          className="flex-1 py-2 bg-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-300"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={async () => {
                            await updateOrderStatus(confirmForward.id!, confirmForward.status, 'Forwarded result from order ' + forwardOrder!.id, forwardOrder!.resultFile ?? undefined, forwardOrder!.successLink ?? undefined);
                            setForwardOrder(null);
                            setConfirmForward(null);
                            setSuccessMessage({ title: 'Success!', message: `Result forwarded to ${confirmForward.serviceTitle} for ${confirmForward.userEmail}` });
                            setShowSuccess(true);
                          }}
                          className="flex-1 py-2 bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700"
                        >
                          Confirm
                        </button>
                      </div>
                    </div>
                  ) : (
                    orders
                      .filter(o => o.status === 'pending')
                      .map(o => (
                        <button 
                          key={o.id}
                          onClick={() => setConfirmForward(o)}
                          className="w-full p-4 text-left bg-slate-50 border border-slate-200 rounded-2xl hover:bg-indigo-50 transition-colors"
                        >
                          <p className="font-bold text-slate-900">{o.serviceTitle}</p>
                          <p className="text-xs text-slate-500">{o.userEmail}</p>
                        </button>
                      ))
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirm && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDeleteConfirm(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6 text-center"
            >
              <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold mb-2">Are you sure?</h3>
              <p className="text-slate-500 mb-6">This action cannot be undone. This {deleteConfirm.type} will be permanently removed.</p>
              <div className="flex gap-3">
                <button onClick={() => setDeleteConfirm(null)} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl hover:bg-slate-200 transition-all">Cancel</button>
                <button 
                  onClick={() => {
                    if (deleteConfirm.type === 'user') handleDeleteUser(deleteConfirm.id);
                    else {
                      deleteOrder(deleteConfirm.id);
                      setDeleteConfirm(null);
                    }
                  }}
                  className="flex-1 py-3 bg-red-600 text-white font-bold rounded-2xl hover:bg-red-700 transition-all shadow-lg shadow-red-500/20"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reject Prompt Modal */}
      <AnimatePresence>
        {rejectPrompt && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setRejectPrompt(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6"
            >
              <h3 className="text-xl font-bold mb-4">Reject Order</h3>
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700">Rejection Reason</label>
                  <textarea 
                    value={rejectionNote || ''}
                    onChange={(e) => setRejectionNote(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all min-h-[100px]"
                    placeholder="Enter reason for rejection..."
                  />
                </div>
                <div className="flex gap-3">
                  <button onClick={() => setRejectPrompt(null)} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl hover:bg-slate-200 transition-all">Cancel</button>
                  <button 
                    onClick={() => {
                      updateOrderStatus(rejectPrompt.id, 'rejected', rejectionNote || rejectPrompt.defaultNote);
                      setRejectPrompt(null);
                    }}
                    className="flex-1 py-3 bg-red-600 text-white font-bold rounded-2xl hover:bg-red-700 transition-all shadow-lg shadow-red-500/20"
                  >
                    Reject Order
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Balance Update Modal */}
      <AnimatePresence>
        {balancePrompt && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setBalancePrompt(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6"
            >
              <h3 className="text-xl font-bold mb-4">Update Balance</h3>
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700">New Balance (৳)</label>
                  <input 
                    type="number"
                    value={newBalanceValue || ''}
                    onChange={(e) => setNewBalanceValue(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                    placeholder="Enter amount..."
                    autoFocus
                  />
                </div>
                <div className="flex gap-3">
                  <button onClick={() => setBalancePrompt(null)} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl hover:bg-slate-200 transition-all">Cancel</button>
                  <button 
                    onClick={() => {
                      updateUserBalance(balancePrompt.uid, Number(newBalanceValue));
                      setBalancePrompt(null);
                    }}
                    className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20"
                  >
                    Update
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Report Selection Modal */}
      <AnimatePresence>
        {isEditUserModalOpen && editingUser && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsEditUserModalOpen(false)} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6">
              <h3 className="text-xl font-bold mb-4">Edit User Details</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Email</label>
                  <input type="email" defaultValue={editingUser.email} onBlur={(e) => updateUser(editingUser.uid, { email: e.target.value })} className="w-full p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">WhatsApp</label>
                  <input type="text" defaultValue={editingUser.whatsapp || ''} onBlur={(e) => updateUser(editingUser.uid, { whatsapp: e.target.value })} className="w-full p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Password</label>
                  <input type="text" defaultValue={editingUser.password || ''} onBlur={(e) => updateUser(editingUser.uid, { password: e.target.value })} className="w-full p-2 border rounded-lg" />
                </div>
                <button onClick={() => setIsEditUserModalOpen(false)} className="w-full bg-indigo-600 text-white py-2 rounded-lg font-bold">Close</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reportModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setReportModalOpen(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6"
            >
              <h3 className="text-xl font-bold mb-4">Download Report</h3>
              <p className="text-slate-500 mb-6 text-sm">Select the type of report you want to download as a CSV file.</p>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">From</label>
                  <input type="date" value={reportStartDate} onChange={(e) => setReportStartDate(e.target.value)} className="w-full text-xs p-2 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">To</label>
                  <input type="date" value={reportEndDate} onChange={(e) => setReportEndDate(e.target.value)} className="w-full text-xs p-2 border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div className="space-y-3">
                <button 
                  onClick={() => { handleDownloadReport('1'); setReportModalOpen(false); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Products Statement</p>
                    <p className="text-xs text-slate-500">Sales and revenue by product</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                <button 
                  onClick={() => { handleDownloadReport('2'); setReportModalOpen(false); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Users Statement</p>
                    <p className="text-xs text-slate-500">Search and download specific user statement</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                <button 
                  onClick={() => { handleDownloadReport('all_users'); setReportModalOpen(false); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">All Users</p>
                    <p className="text-xs text-slate-500">Download all users with full details</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                <button 
                  onClick={() => { handleDownloadReport('3'); setReportModalOpen(false); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Orders Statement</p>
                    <p className="text-xs text-slate-500">Complete history of all orders</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                <button 
                  onClick={() => setReportModalOpen(false)}
                  className="w-full py-3 text-slate-500 font-bold hover:text-slate-700 transition-all"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* User Specific Report Modal */}
      <AnimatePresence>
        {userReportModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setUserReportModalOpen(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6"
            >
              <div className="flex items-center gap-4 mb-6">
                <img src={userReportModalOpen.photoURL} alt="" className="w-12 h-12 rounded-full" referrerPolicy="no-referrer" />
                <div>
                  <h3 className="text-xl font-bold text-slate-900">{userReportModalOpen.displayName}</h3>
                  <p className="text-sm text-slate-500">{userReportModalOpen.email}</p>
                </div>
              </div>
              
              <p className="text-slate-500 mb-6 text-sm">Select the information you want to download for this user.</p>
              
              <div className="space-y-3">
                <button 
                  onClick={() => { handleDownloadUserReport(userReportModalOpen, 'recharge'); setUserReportModalOpen(null); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Recharge History</p>
                    <p className="text-xs text-slate-500">All top-ups and recharge orders</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                
                <button 
                  onClick={() => { handleDownloadUserReport(userReportModalOpen, 'orders'); setUserReportModalOpen(null); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Service Orders</p>
                    <p className="text-xs text-slate-500">All non-recharge service requests</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                
                <button 
                  onClick={() => { handleDownloadUserReport(userReportModalOpen, 'profile'); setUserReportModalOpen(null); }}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group"
                >
                  <div className="text-left">
                    <p className="font-bold text-slate-900 group-hover:text-indigo-700">Profile Information</p>
                    <p className="text-xs text-slate-500">Account details and current balance</p>
                  </div>
                  <Download className="w-5 h-5 text-slate-400 group-hover:text-indigo-500" />
                </button>
                
                <button 
                  onClick={() => setUserReportModalOpen(null)}
                  className="w-full py-3 text-slate-500 font-bold hover:text-slate-700 transition-all"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Report User Search Modal */}
      <AnimatePresence>
        {reportUserSearchModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setReportUserSearchModalOpen(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl p-6 max-h-[80vh] flex flex-col"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">Select User</h2>
                  <p className="text-slate-500 text-sm">Search and select a user to download their statement.</p>
                </div>
                <button 
                  onClick={() => setReportUserSearchModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>

              <div className="relative mb-6">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Search users by name or email..." 
                  value={reportUserSearchQuery || ''}
                  onChange={(e) => setReportUserSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-12 pr-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-2">
                {filteredReportUsers.length > 0 ? (
                  filteredReportUsers.map((user, i) => (
                    <button
                      key={user.uid || `report-user-${i}`}
                      onClick={() => {
                        setUserReportModalOpen(user);
                        setReportUserSearchModalOpen(false);
                      }}
                      className="w-full flex items-center justify-between p-4 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all group text-left"
                    >
                      <div className="flex items-center gap-4">
                        <img src={user.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.displayName || 'User')}&background=random`} alt="" className="w-10 h-10 rounded-full" referrerPolicy="no-referrer" />
                        <div>
                          <p className="font-bold text-slate-900 group-hover:text-indigo-700">{user.displayName}</p>
                          <p className="text-xs text-slate-500">{user.email}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-emerald-600">৳{user.balance.toLocaleString()}</p>
                        <p className="text-[10px] text-slate-400">Balance</p>
                      </div>
                    </button>
                  ))
                ) : (
                  <div className="text-center py-12">
                    <p className="text-slate-500">No users found matching your search.</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Success Notification */}
      <AnimatePresence>
        {showSuccess && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            className="fixed bottom-8 right-8 z-[100] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 flex items-center gap-4 min-w-[320px]"
          >
            <div className="w-12 h-12 bg-emerald-100 rounded-xl flex items-center justify-center shrink-0">
              <UserCheck className="w-6 h-6 text-emerald-600" />
            </div>
            <div className="flex-1">
              <p className="font-bold text-slate-900">{successMessage.title}</p>
              <p className="text-sm text-slate-500">{successMessage.message}</p>
            </div>
            <button 
              onClick={() => setShowSuccess(false)}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
            >
              <X className="w-4 h-4 text-slate-400" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Trash Item View Details Modal */}
      <AnimatePresence>
        {viewingTrashItem && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
            >
              {/* Header */}
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-base shadow-sm",
                    viewingTrashItem.type === 'order' ? "bg-amber-100 text-amber-600" :
                    viewingTrashItem.type === 'user' ? "bg-blue-100 text-blue-600" :
                    "bg-purple-100 text-purple-600"
                  )}>
                    <Eye className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-slate-900 text-lg">Trash Item Details</h3>
                      <span className={cn(
                        "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider",
                        viewingTrashItem.type === 'order' ? "bg-amber-100 text-amber-700" :
                        viewingTrashItem.type === 'user' ? "bg-blue-100 text-blue-700" :
                        "bg-purple-100 text-purple-700"
                      )}>
                        {viewingTrashItem.type}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Deleted At: {viewingTrashItem.deletedAt?.toDate?.().toLocaleString() || 'Unknown'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setViewingTrashItem(null)}
                  className="p-2 hover:bg-slate-200/60 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-800 text-sm">
                {viewingTrashItem.type === 'order' && (() => {
                  const ord = viewingTrashItem.data || {};
                  return (
                    <div className="space-y-5">
                      {/* Basic Meta Cards */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Order ID</span>
                          <span className="font-mono font-bold text-slate-900 text-sm">A{viewingTrashItem.id?.slice(0, 3)}</span>
                          <span className="text-[9px] text-slate-400 block truncate font-mono">({viewingTrashItem.id})</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                          <span className={cn(
                            "inline-block px-2 py-0.5 rounded-md text-xs font-bold capitalize mt-0.5",
                            ord.status === 'completed' ? "bg-emerald-100 text-emerald-700" :
                            ord.status === 'rejected' ? "bg-red-100 text-red-700" :
                            ord.status === 'processing' ? "bg-blue-100 text-blue-700" :
                            "bg-amber-100 text-amber-700"
                          )}>
                            {ord.status || 'Pending'}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Price</span>
                          <span className="font-bold text-slate-900 text-sm">৳{ord.price ?? 0}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">User ID</span>
                          <span className="font-mono font-bold text-indigo-600 text-sm">{ord.userId || allUsers.find(u => u.uid === ord.uid)?.userId || 'N/A'}</span>
                        </div>
                      </div>

                      {/* Service & User Details */}
                      <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Service Name</span>
                            <h4 className="font-bold text-slate-900 text-base">{ord.serviceTitle || 'N/A'}</h4>
                          </div>
                          {ord.category && (
                            <span className="px-2.5 py-1 bg-white border border-slate-200 text-slate-600 rounded-lg text-xs font-bold">
                              {ord.category}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 pt-1 border-t border-slate-200/60 flex flex-wrap gap-x-4 gap-y-1">
                          <span><strong>User Email:</strong> {ord.userEmail || 'N/A'}</span>
                          {ord.createdAt && <span><strong>Ordered At:</strong> {ord.createdAt?.toDate?.().toLocaleString?.() || 'N/A'}</span>}
                          {ord.option && <span><strong>Option:</strong> {typeof ord.option === 'object' ? ord.option.name : ord.option}</span>}
                        </div>
                        {/* Timeline Date Cards (Order Date, Approve Date, Delete Date) */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                            <div className="flex items-center gap-1 mb-1">
                              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                              <span className="text-[10px] font-bold uppercase text-slate-500">Order Date (অর্ডারের তারিখ)</span>
                            </div>
                            <span className="text-xs font-bold text-slate-800 block">
                              {(() => {
                                const f = formatDateTime(ord.createdAt || ord.date);
                                if (f) return `${f.dateStr} (${f.timeStr})`;
                                return ord.date || 'N/A';
                              })()}
                            </span>
                          </div>

                          <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/80 shadow-2xs">
                            <div className="flex items-center gap-1 mb-1">
                              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-[10px] font-bold uppercase text-emerald-700">Approve Date (অ্যাপ্রুভের তারিখ)</span>
                            </div>
                            <span className="text-xs font-bold text-emerald-800 block">
                              {(() => {
                                const ad = ord.approvedAt || ord.completedAt || (ord.status === 'completed' ? ord.updatedAt : null);
                                const f = formatDateTime(ad);
                                if (f) return `${f.dateStr} (${f.timeStr})`;
                                if (ord.status === 'completed') return 'অনুমোদিত (অ্যাপ্রুভড)';
                                if (ord.status === 'rejected') return 'বাতিলকৃত (Rejected)';
                                if (ord.status === 'processing') return 'প্রসেসিং (Processing)';
                                return 'পেন্ডিং / অনুমোদন হয়নি';
                              })()}
                            </span>
                          </div>

                          <div className="bg-rose-50/60 p-2.5 rounded-xl border border-rose-200/80 shadow-2xs">
                            <div className="flex items-center gap-1 mb-1">
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              <span className="text-[10px] font-bold uppercase text-rose-700">Delete Date (কবে ডিলিট হলো)</span>
                            </div>
                            <span className="text-xs font-bold text-rose-800 block">
                              {(() => {
                                const f = formatDateTime(viewingTrashItem.deletedAt);
                                if (f) return `${f.dateStr} (${f.timeStr})`;
                                return 'N/A';
                              })()}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Submitted Order Data */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-indigo-500" />
                            Submitted Order Data (ইউজারের দেওয়া তথ্য)
                          </label>
                          {ord.data && (
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(ord.data);
                                alert('অর্ডার ডাটা কপি করা হয়েছে!');
                              }}
                              className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100 transition-colors cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              Copy Data
                            </button>
                          )}
                        </div>
                        {ord.data ? (
                          <div className="p-4 bg-slate-900 text-emerald-400 rounded-2xl font-mono text-xs whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed shadow-inner">
                            {ord.data}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-100">কোনো টেক্সট তথ্য দেওয়া হয়নি।</p>
                        )}
                      </div>

                      {/* User Uploaded Documents */}
                      <div className="space-y-2">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                          <FileUp className="w-3.5 h-3.5 text-indigo-500" />
                          User Uploaded Files / Documents (সংযুক্ত ফাইল)
                        </label>
                        {((ord.fileURLs && ord.fileURLs.length > 0) || ord.fileURL) ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {(ord.fileURLs || [ord.fileURL]).map((url: string, idx: number) => {
                              const isImg = url.startsWith('data:image/') || url.match(/\.(jpeg|jpg|gif|png|webp)($|\?)/i);
                              return (
                                <div key={idx} className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between gap-3 shadow-sm">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {isImg ? (
                                      <img src={url} alt="file" className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0" />
                                    ) : (
                                      <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                                        <FileText className="w-5 h-5" />
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-slate-800 truncate">Document {idx + 1}</p>
                                      <span className="text-[10px] text-slate-400">Attached file</span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition-colors"
                                      title="Open in new tab"
                                    >
                                      <ExternalLink className="w-4 h-4" />
                                    </a>
                                    <button
                                      onClick={() => {
                                        const safeTitle = (ord.serviceTitle || 'order').replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                        const ext = getExtensionFromUrl(url);
                                        downloadFile(url, `${safeTitle}_doc_${idx + 1}.${ext}`);
                                      }}
                                      className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                      title="Download"
                                    >
                                      <Download className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-100">কোনো ফাইল সংযুক্ত নেই।</p>
                        )}
                      </div>

                      {/* Admin Delivery Result / Success Link / Rejection Reason */}
                      {(ord.successLink || ord.resultFile || ord.rejectionReason) && (
                        <div className="space-y-2 pt-2 border-t border-slate-200/80">
                          <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                            Delivered Result / Status Info (ডেলিভারি করা ডাটা বা ফলাফল)
                          </label>
                          <div className="bg-emerald-50/60 p-4 rounded-2xl border border-emerald-200/80 space-y-3">
                            {ord.successLink && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">Success Link / Delivery Link:</span>
                                <div className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-emerald-200">
                                  <span className="text-xs font-mono text-emerald-700 truncate flex-1">{ord.successLink}</span>
                                  <a 
                                    href={ord.successLink} 
                                    target="_blank" 
                                    rel="noopener noreferrer" 
                                    className="px-2.5 py-1 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 flex items-center gap-1 shrink-0"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Open
                                  </a>
                                  <button
                                    onClick={() => {
                                      navigator.clipboard.writeText(ord.successLink);
                                      alert('ডেলিভারি লিংক কপি করা হয়েছে!');
                                    }}
                                    className="px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-200 flex items-center gap-1 shrink-0 cursor-pointer"
                                  >
                                    <Copy className="w-3 h-3" />
                                    Copy
                                  </button>
                                </div>
                              </div>
                            )}

                            {ord.resultFile && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">Result File:</span>
                                <div className="flex items-center justify-between bg-white p-2.5 rounded-xl border border-emerald-200">
                                  <span className="text-xs font-medium text-slate-700 truncate">Result document attached</span>
                                  <button
                                    onClick={() => {
                                      const safeTitle = (ord.serviceTitle || 'result').replace(/[^a-z0-9]/gi, '_').toLowerCase();
                                      const ext = getExtensionFromUrl(ord.resultFile);
                                      downloadFile(ord.resultFile, `${safeTitle}_result.${ext}`);
                                    }}
                                    className="px-3 py-1 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 flex items-center gap-1 shrink-0 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    Download Result
                                  </button>
                                </div>
                              </div>
                            )}

                            {ord.rejectionReason && (
                              <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 text-xs">
                                <strong className="block font-bold mb-0.5">Rejection Reason:</strong>
                                {ord.rejectionReason}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {viewingTrashItem.type === 'user' && (() => {
                  const u = viewingTrashItem.data || {};
                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">User Name</span>
                          <span className="font-bold text-slate-900 text-sm">{u.displayName || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">User ID</span>
                          <span className="font-mono font-bold text-indigo-600 text-sm">{u.userId || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Balance</span>
                          <span className="font-bold text-emerald-600 text-sm">৳{u.balance || 0}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Email</span>
                          <span className="text-xs text-slate-700 truncate block">{u.email || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">WhatsApp / Phone</span>
                          <span className="text-xs text-slate-700 block">{u.whatsapp || u.phone || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Role</span>
                          <span className="text-xs font-bold uppercase text-slate-700 block">{u.role || 'user'}</span>
                        </div>
                      </div>

                      {/* User Timeline Date Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                          <div className="flex items-center gap-1 mb-1">
                            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                            <span className="text-[10px] font-bold uppercase text-slate-500">Registration Date</span>
                          </div>
                          <span className="text-xs font-bold text-slate-800 block">
                            {(() => {
                              const f = formatDateTime(u.createdAt);
                              if (f) return `${f.dateStr} (${f.timeStr})`;
                              return 'N/A';
                            })()}
                          </span>
                        </div>

                        <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/80 shadow-2xs">
                          <div className="flex items-center gap-1 mb-1">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-[10px] font-bold uppercase text-emerald-700">Approve Date</span>
                          </div>
                          <span className="text-xs font-bold text-emerald-800 block">
                            {(() => {
                              const f = formatDateTime(u.approvedAt);
                              if (f) return `${f.dateStr} (${f.timeStr})`;
                              if (u.isApproved === true) return 'অনুমোদিত';
                              return 'পেন্ডিং অনুমোদন';
                            })()}
                          </span>
                        </div>

                        <div className="bg-rose-50/60 p-2.5 rounded-xl border border-rose-200/80 shadow-2xs">
                          <div className="flex items-center gap-1 mb-1">
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            <span className="text-[10px] font-bold uppercase text-rose-700">Deleted Date</span>
                          </div>
                          <span className="text-xs font-bold text-rose-800 block">
                            {(() => {
                              const f = formatDateTime(viewingTrashItem.deletedAt);
                              if (f) return `${f.dateStr} (${f.timeStr})`;
                              return 'N/A';
                            })()}
                          </span>
                        </div>
                      </div>

                      {u.orders && u.orders.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Deleted Orders of User ({u.orders.length})</h4>
                          <div className="max-h-60 overflow-y-auto space-y-2">
                            {u.orders.map((o: any, idx: number) => (
                              <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs flex items-center justify-between">
                                <div>
                                  <span className="font-bold text-slate-800">{o.serviceTitle}</span>
                                  <span className="text-slate-400 block text-[10px]">ID: {o.id}</span>
                                </div>
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-200 text-slate-700">
                                  {o.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {viewingTrashItem.type === 'product' && (() => {
                  const p = viewingTrashItem.data || {};
                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Title (English)</span>
                          <span className="font-bold text-slate-900 text-sm">{p.titleEn || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Title (Bangla)</span>
                          <span className="font-bold text-slate-900 text-sm">{p.titleBn || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Category</span>
                          <span className="font-bold text-slate-900 text-sm">{p.category || 'N/A'}</span>
                        </div>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Price</span>
                          <span className="font-bold text-emerald-600 text-sm">৳{p.price || 0}</span>
                        </div>
                      </div>
                      {p.description && (
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-600">
                          <strong>Description:</strong> {p.description}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Modal Footer */}
              <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
                <button
                  onClick={() => {
                    const item = viewingTrashItem;
                    setViewingTrashItem(null);
                    restoreItem(item);
                  }}
                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-xs sm:text-sm hover:bg-emerald-700 transition-all flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restore This Item
                </button>
                <button
                  onClick={() => setViewingTrashItem(null)}
                  className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Service Modal */}
      <ServiceModal 
        isOpen={isServiceModalOpen}
        onClose={() => {
          setIsServiceModalOpen(false);
          setEditingService(null);
        }}
        service={editingService}
        onSave={async (data) => {
          if (editingService) {
            await updateProduct(editingService.id, data);
          } else {
            await addProduct(data as any);
          }
          setIsServiceModalOpen(false);
          setEditingService(null);
        }}
      />
    </div>
  );
};

interface ServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: Product | null;
  onSave: (data: Partial<Product>) => Promise<void>;
}

const ServiceModal: React.FC<ServiceModalProps> = ({ isOpen, onClose, service, onSave }) => {
  const [formData, setFormData] = useState<Partial<Product>>({
    titleBn: '',
    titleEn: '',
    category: 'NID',
    shortDescription: '',
    fullDescription: '',
    price: 0,
    discountPrice: null,
    deliveryTime: '',
    requiredDocuments: '',
    instructions: '',
    orderButtonText: 'অর্ডার করুন',
    displayOrder: 0,
    isActive: true,
    showFileUpload: true,
    requiresFileUpload: false,
    isDriveLinkMode: false,
    autoDeliveryLink: '',
    providerServiceId: '',
    color: 'bg-indigo-500',
    iconName: 'LayoutGrid',
    defaultData: '',
    options: []
  });

  const handleDemoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileType = file.type.includes('pdf') ? 'pdf' : 'image';
    
    // Check file size (limit to 5MB for base64 storage)
    if (file.size > 5 * 1024 * 1024) {
      alert('File is too large! Please upload a file smaller than 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64String = event.target?.result as string;
      setFormData({
        ...formData,
        demoUrl: base64String,
        demoFileType: fileType as 'image' | 'pdf'
      });
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (service) {
      setFormData({
        ...service,
        iconName: service.iconName || 'LayoutGrid',
        options: service.options || [],
        isDriveLinkMode: service.isDriveLinkMode || false,
        autoDeliveryLink: service.autoDeliveryLink || ''
      });
    } else {
      setFormData({
        titleBn: '',
        titleEn: '',
        category: 'NID',
        shortDescription: '',
        fullDescription: '',
        price: 0,
        discountPrice: null,
        deliveryTime: '',
        requiredDocuments: '',
        instructions: '',
        orderButtonText: 'অর্ডার করুন',
        displayOrder: 0,
        isActive: true,
        showFileUpload: true,
        requiresFileUpload: false,
        isDriveLinkMode: false,
        autoDeliveryLink: '',
        providerServiceId: '',
        color: 'bg-indigo-500',
        iconName: 'LayoutGrid',
        defaultData: '',
        options: []
      });
    }
  }, [service, isOpen]);

  const addOption = () => {
    const currentOptions = formData.options || [];
    setFormData({
      ...formData,
      options: [...currentOptions, { name: '', price: 0 }]
    });
  };

  const removeOption = (index: number) => {
    const currentOptions = formData.options || [];
    setFormData({
      ...formData,
      options: currentOptions.filter((_, i) => i !== index)
    });
  };

  const updateOption = (index: number, field: 'name' | 'price' | 'autoDeliveryLink' | 'isActive', value: string | number | boolean | undefined) => {
    const currentOptions = formData.options || [];
    const newOptions = [...currentOptions];
    newOptions[index] = { ...newOptions[index], [field]: value };
    setFormData({ ...formData, options: newOptions });
  };

  const colors = [
    { name: 'Indigo', class: 'bg-indigo-500' },
    { name: 'Blue', class: 'bg-blue-600' },
    { name: 'Emerald', class: 'bg-emerald-500' },
    { name: 'Amber', class: 'bg-amber-500' },
    { name: 'Rose', class: 'bg-rose-500' },
    { name: 'Violet', class: 'bg-violet-600' },
    { name: 'Cyan', class: 'bg-cyan-500' },
    { name: 'Slate', class: 'bg-slate-700' },
    { name: 'Orange', class: 'bg-orange-500' },
    { name: 'Teal', class: 'bg-teal-500' },
    { name: 'Pink', class: 'bg-pink-500' },
    { name: 'Red', class: 'bg-red-600' }
  ];

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
      >
        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div>
            <h2 className="text-xl font-black text-slate-900">{service ? 'Edit Service' : 'Add New Service'}</h2>
            <p className="text-sm text-slate-500">Fill in the details below to {service ? 'update' : 'create'} a service.</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white rounded-full transition-all shadow-sm border border-transparent hover:border-slate-200">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Basic Info */}
            <div className="space-y-6">
              <h3 className="text-sm font-black text-indigo-600 uppercase tracking-widest">Basic Information</h3>
              
              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Service Name (Bangla)</label>
                <input 
                  type="text"
                  value={formData.titleBn || ''}
                  onChange={(e) => setFormData({ ...formData, titleBn: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  placeholder="উদা: নতুন জন্ম নিবন্ধন"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Service Name (English)</label>
                <input 
                  type="text"
                  value={formData.titleEn || ''}
                  onChange={(e) => setFormData({ ...formData, titleEn: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  placeholder="e.g. New Birth Registration"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">Category</label>
                  <select 
                    value={formData.category || 'NID'}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  >
                    {['NID', 'Certificate', 'Biometric', 'Location', 'Passport', 'Server', 'Tax', 'Government', 'Social', 'Premium'].map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">Display Order</label>
                  <input 
                    type="number"
                    value={formData.displayOrder || 0}
                    onChange={(e) => setFormData({ ...formData, displayOrder: Number(e.target.value) })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">Price (৳)</label>
                  <input 
                    type="number"
                    value={formData.price || 0}
                    onChange={(e) => setFormData({ ...formData, price: Number(e.target.value) })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">Discount Price (৳)</label>
                  <input 
                    type="number"
                    value={formData.discountPrice || ''}
                    onChange={(e) => setFormData({ ...formData, discountPrice: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                    placeholder="Optional"
                  />
                </div>
              </div>

              {/* Individual Markup Settings */}
              <div className="bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100 space-y-4">
                <h4 className="text-xs font-black text-indigo-600 uppercase tracking-widest flex items-center gap-2">
                  <Zap className="w-3 h-3" />
                  API Reselling Settings
                </h4>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-600">Provider Service ID</label>
                  <input 
                    type="text"
                    value={formData.providerServiceId || ''}
                    onChange={(e) => setFormData({ ...formData, providerServiceId: e.target.value })}
                    className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                    placeholder="e.g. 123"
                  />
                  <p className="text-[10px] text-slate-400">The ID of this service on the provider's panel.</p>
                </div>
              </div>

              {/* Individual Markup Settings */}
              <div className="bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100 space-y-4">
                <h4 className="text-xs font-black text-indigo-600 uppercase tracking-widest flex items-center gap-2">
                  <DollarSign className="w-3 h-3" />
                  Individual Markup (Optional)
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-600">Markup Type</label>
                    <select 
                      value={formData.markupType || ''}
                      onChange={(e) => setFormData({ ...formData, markupType: e.target.value as any || null })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                    >
                      <option value="">Use Global Settings</option>
                      <option value="flat">Flat Amount (৳)</option>
                      <option value="percentage">Percentage (%)</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-600">Markup Value</label>
                    <input 
                      type="number"
                      value={formData.markupValue ?? ''}
                      onChange={(e) => setFormData({ ...formData, markupValue: e.target.value ? Number(e.target.value) : null })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                      placeholder="0"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  If set, this will override the Global Markup settings for this specific service.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Delivery Time</label>
                <input 
                  type="text"
                  value={formData.deliveryTime || ''}
                  onChange={(e) => setFormData({ ...formData, deliveryTime: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  placeholder="e.g. 1-2 Hours, 24 Hours"
                />
              </div>

              <div className="space-y-4 pt-4">
                <h3 className="text-sm font-black text-indigo-600 uppercase tracking-widest">Visual Style</h3>
                
                <div className="space-y-3">
                  <label className="text-sm font-bold text-slate-700">Select Icon</label>
                  <div className="grid grid-cols-6 gap-2 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-2xl border border-slate-200 custom-scrollbar">
                    {Object.entries(icons).map(([name, Icon]) => (
                      <button
                        key={name}
                        onClick={() => setFormData({ ...formData, iconName: name })}
                        className={cn(
                          "p-3 rounded-xl flex items-center justify-center transition-all",
                          formData.iconName === name 
                            ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20" 
                            : "bg-white text-slate-400 hover:text-slate-600 border border-slate-100"
                        )}
                        title={name}
                      >
                        <Icon className="w-5 h-5" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-sm font-bold text-slate-700">Select Color Theme</label>
                  <div className="grid grid-cols-6 gap-2">
                    {colors.map((color) => (
                      <button
                        key={color.class}
                        onClick={() => setFormData({ ...formData, color: color.class })}
                        className={cn(
                          "w-full aspect-square rounded-xl transition-all border-2",
                          formData.color === color.class 
                            ? "border-indigo-600 scale-110 shadow-md" 
                            : "border-transparent hover:scale-105"
                        )}
                        title={color.name}
                      >
                        <div className={cn("w-full h-full rounded-lg", color.class)} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Descriptions & Details */}
            <div className="space-y-6">
              <h3 className="text-sm font-black text-indigo-600 uppercase tracking-widest">Service Details</h3>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Short Description</label>
                <textarea 
                  value={formData.shortDescription || ''}
                  onChange={(e) => setFormData({ ...formData, shortDescription: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium h-20 resize-none"
                  placeholder="A brief overview of the service..."
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Required Documents</label>
                <textarea 
                  value={formData.requiredDocuments || ''}
                  onChange={(e) => setFormData({ ...formData, requiredDocuments: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium h-24 resize-none"
                  placeholder="List documents required (one per line)..."
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Instructions / Notes</label>
                <textarea 
                  value={formData.instructions || ''}
                  onChange={(e) => setFormData({ ...formData, instructions: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium h-24 resize-none"
                  placeholder="Special instructions for the user..."
                />
              </div>

              {/* Service Demo Upload */}
              <div className="space-y-2 p-4 bg-amber-50 rounded-2xl border border-amber-100">
                <label className="text-sm font-bold text-amber-900 flex items-center gap-2">
                  <Eye className="w-4 h-4" />
                  Service Demo (Image or PDF)
                </label>
                <div className="flex flex-col gap-3">
                  <input 
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleDemoUpload}
                    className="text-xs file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-amber-100 file:text-amber-700 hover:file:bg-amber-200"
                  />
                  {formData.demoUrl && (
                    <div className="flex items-center justify-between bg-white p-2 rounded-lg border border-amber-200">
                      <span className="text-[10px] font-bold text-amber-600 truncate max-w-[150px]">
                        Demo File Loaded ({formData.demoFileType?.toUpperCase()})
                      </span>
                      <button 
                        onClick={() => setFormData({ ...formData, demoUrl: null, demoFileType: null })}
                        className="p-1 hover:bg-red-50 text-red-500 rounded-md transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-amber-600 font-medium italic">
                    * This file will be shown to users as a demo for this service.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Order Button Text</label>
                <input 
                  type="text"
                  value={formData.orderButtonText || ''}
                  onChange={(e) => setFormData({ ...formData, orderButtonText: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium"
                  placeholder="Default: অর্ডার করুন"
                />
              </div>

              <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <div>
                  <p className="text-sm font-bold text-slate-900">Show File Upload Field</p>
                  <p className="text-xs text-slate-500">Allow users to upload files for this service</p>
                </div>
                <button 
                  onClick={() => setFormData({ ...formData, showFileUpload: !formData.showFileUpload })}
                  className={cn(
                    "w-12 h-6 rounded-full transition-all relative",
                    formData.showFileUpload ? "bg-indigo-600" : "bg-slate-300"
                  )}
                >
                  <div className={cn(
                    "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                    formData.showFileUpload ? "right-1" : "left-1"
                  )} />
                </button>
              </div>

              {formData.showFileUpload && (
                <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <div>
                    <p className="text-sm font-bold text-slate-900">Require File Upload</p>
                    <p className="text-xs text-slate-500">Force user to upload a document</p>
                  </div>
                  <button 
                    onClick={() => setFormData({ ...formData, requiresFileUpload: !formData.requiresFileUpload })}
                    className={cn(
                      "w-12 h-6 rounded-full transition-all relative",
                      formData.requiresFileUpload ? "bg-indigo-600" : "bg-slate-300"
                    )}
                  >
                    <div className={cn(
                      "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                      formData.requiresFileUpload ? "right-1" : "left-1"
                    )} />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
                <div>
                  <p className="text-sm font-bold text-indigo-900">Google Drive Link Mode</p>
                  <p className="text-xs text-indigo-600">On: User must provide Drive Link.</p>
                </div>
                <button 
                  onClick={() => setFormData({ ...formData, isDriveLinkMode: !formData.isDriveLinkMode })}
                  className={cn(
                    "w-12 h-6 rounded-full transition-all relative",
                    formData.isDriveLinkMode ? "bg-indigo-600" : "bg-slate-300"
                  )}
                >
                  <div className={cn(
                    "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                    formData.isDriveLinkMode ? "right-1" : "left-1"
                  )} />
                </button>
              </div>

              <div className="space-y-4 pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-indigo-600 uppercase tracking-widest">Service Options</h3>
                  <button 
                    onClick={addOption}
                    className="flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg transition-all"
                  >
                    <Plus className="w-3 h-3" /> Add Option
                  </button>
                </div>
                
                <div className="space-y-3">
                  {(formData.options || []).map((option, index) => (
                    <div key={option.id || `opt-${index}`} className="flex gap-2 items-start bg-white p-3 rounded-xl border border-slate-100 shadow-sm">
                      <div className="flex-1 space-y-2">
                        <input 
                          type="text"
                          value={option.name || ''}
                          onChange={(e) => updateOption(index, 'name', e.target.value)}
                          placeholder="Option Name (e.g. 3 Months)"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        />
                        <input 
                          type="number"
                          value={option.price || 0}
                          onChange={(e) => updateOption(index, 'price', Number(e.target.value))}
                          placeholder="Price"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        />
                        <input 
                          type="url"
                          value={option.autoDeliveryLink || ''}
                          onChange={(e) => updateOption(index, 'autoDeliveryLink', e.target.value)}
                          placeholder="Auto Delivery Link (Optional)"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <button 
                          onClick={() => updateOption(index, 'isActive', option.isActive === undefined ? false : !option.isActive)}
                          className={cn("p-2 rounded-lg transition-all", (option.isActive === false) ? "text-slate-400 bg-slate-100 hover:bg-slate-200" : "text-emerald-500 hover:bg-emerald-50")}
                          title={(option.isActive === false) ? "Option Hidden" : "Option Visible"}
                        >
                          {(option.isActive === false) ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button 
                          onClick={() => removeOption(index)}
                          className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {(formData.options || []).length === 0 && (
                    <div className="text-center py-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                      <p className="text-xs text-slate-400">No options added yet. Click "Add Option" to create variations.</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2 pt-4">
                <label className="text-sm font-bold text-slate-700">Auto Delivery Link (Optional)</label>
                <input 
                  type="url"
                  value={formData.autoDeliveryLink || ''}
                  onChange={(e) => setFormData({ ...formData, autoDeliveryLink: e.target.value })}
                  className="w-full px-4 py-3 bg-indigo-50 border border-indigo-100 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium text-indigo-900"
                  placeholder="https://drive.google.com/... (Instant Delivery)"
                />
                <p className="text-[10px] text-indigo-500 italic">
                  * If provided, the user will receive this link immediately after ordering.
                </p>
              </div>
            </div>

            {/* Full Description & Form Template */}
            <div className="md:col-span-2 space-y-6">
              <h3 className="text-sm font-black text-indigo-600 uppercase tracking-widest">Advanced Configuration</h3>
              
              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700">Full Description (Markdown supported)</label>
                <textarea 
                  value={formData.fullDescription || ''}
                  onChange={(e) => setFormData({ ...formData, fullDescription: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium h-32 resize-none"
                  placeholder="Detailed information about the service..."
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-slate-700">Order Form Template (JSON)</label>
                  <span className="text-[10px] bg-indigo-100 text-indigo-600 px-2 py-0.5 rounded-full font-bold uppercase">Advanced</span>
                </div>
                <textarea 
                  value={formData.defaultData || ''}
                  onChange={(e) => setFormData({ ...formData, defaultData: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-900 text-emerald-400 border border-slate-800 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-mono text-xs h-40 resize-none"
                  placeholder='[{"label": "NID Number", "type": "text", "required": true}]'
                />
                <p className="text-[10px] text-slate-400">Define the fields users need to fill when ordering this service.</p>
              </div>

              <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <div>
                  <h4 className="font-bold text-slate-900">Service Status</h4>
                  <p className="text-xs text-slate-500">Toggle visibility of this service on the user panel.</p>
                </div>
                <div 
                  className={cn(
                    "w-12 h-6 rounded-full transition-all relative cursor-pointer",
                    formData.isActive ? "bg-emerald-500" : "bg-slate-300"
                  )} 
                  onClick={() => setFormData({ ...formData, isActive: !formData.isActive })}
                >
                  <div className={cn(
                    "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                    formData.isActive ? "left-7" : "left-1"
                  )} />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-3">
          <button 
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl font-bold text-slate-600 hover:bg-white transition-all border border-transparent hover:border-slate-200"
          >
            Cancel
          </button>
          <button 
            onClick={() => onSave(formData)}
            className="px-8 py-2.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
          >
            {service ? 'Update Service' : 'Create Service'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default AdminPanel;
