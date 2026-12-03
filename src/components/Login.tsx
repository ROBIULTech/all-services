import React, { useState, useEffect, useRef } from 'react';
import { LogIn, ShieldCheck, Shield, Mail, Lock, ArrowLeft, Eye, EyeOff, CheckCircle, MessageSquare, Clock, Monitor, Smartphone, Download, Bookmark, AlertCircle, KeyRound, Send, Check } from 'lucide-react';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, auth, db, doc, getDoc, setDoc, serverTimestamp, query, where, collection, getDocs, signInAnonymously, sendEmailVerification, applyActionCode, RecaptchaVerifier, signInWithPhoneNumber, ConfirmationResult, signOut } from '../firebase';
import { motion } from 'motion/react';
import { Logo } from './Logo';
import { GlobalSettings } from '../types';

interface LoginProps {
  onLogin: (user: any, profile: any) => void;
  globalSettings: GlobalSettings;
}

// Comprehensive Official / Government / Police CUG series prefixes in Bangladesh
// Covers Bangladesh Police, RAB, BGB, DGFI/NSI, Armed Forces, Coast Guard, Ansar, Judiciary, & Ministries
const GOVT_OFFICIAL_PREFIXES = [
  '01320',                         // Bangladesh Police CUG new series (All Ranges)
  '01321',                         // Bangladesh Police / Armed Forces
  '01322',                         // Law Enforcement CUG
  '0171337', '0171338', '0171339', // Bangladesh Police CUG Grameenphone (HQ, Range, SP, OC, Thana)
  '0171336',                       // Police Range & Metropolitan Officers
  '0171329',                       // Police / Intelligence line
  '017777',                        // Rapid Action Battalion (RAB CUG)
  '01769',                         // Border Guard Bangladesh (BGB) & Armed Forces CUG
  '01767',                         // Armed Forces / Ansar & VDP official CUG
  '01768',                         // BGB / Coast Guard lines
  '01550',                         // Bangladesh Govt Teletalk Secretariat & Ministry CUG
  '01552',                         // Govt Public Administration Teletalk CUG
  '01553',                         // Govt Directorate & Field Administration
  '01554',                         // Government Departments & Agencies
  '017290',                        // Judicial / Magistrate / Court Official lines
  '018192',                        // Special Ministry / Executive Govt lines
  '019192',                        // Law Enforcement / High Official Banglalink lines
  '017007',                        // Government Admin Officers
  '017084',                        // Directorate & Upazila Administration CUG
  '017096',                        // Government Executive Officers
];

// Strict WhatsApp Number Validator with Govt Series and Blacklist check
const validateOriginalWhatsApp = (
  numberStr: string,
  blacklistedNumbers: string[] = [],
  blockGovtSeries: boolean = true
): { isValid: boolean; formatted: string; error?: string; isGovtSuspect?: boolean; reason?: string } => {
  const raw = (numberStr || '').trim();
  const digits = raw.replace(/\D/g, '');

  if (!digits || digits.length < 10) {
    return { isValid: false, formatted: '', error: 'অনুগ্রহ করে একটি সঠিক ও সক্রিয় হোয়াটসঅ্যাপ নম্বর লিখুন।' };
  }

  // Reject obvious fake/dummy numbers (e.g. all repeating digits: 01777777777, 00000000000, 11111111111)
  if (/^(\d)\1+$/.test(digits)) {
    return { isValid: false, formatted: '', error: 'ভুল বা ডামি নম্বর গ্রহণযোগ্য নয়! আপনার আসল হোয়াটসঅ্যাপ নম্বর দিন।' };
  }

  // Reject sequential fake digits like 01234567890, 12345678901, 9876543210
  if (digits.includes('12345678') || digits.includes('98765432') || digits.includes('01234567')) {
    return { isValid: false, formatted: '', error: 'ধারাবাহিক ডামি নম্বর দেওয়া যাবে না। অরিজিনাল হোয়াটসঅ্যাপ নম্বর দিন।' };
  }

  let formattedNumber = digits;
  if (digits.length === 13 && digits.startsWith('8801')) {
    formattedNumber = digits.substring(2); // standard 11-digit
  } else if (digits.length === 11 && digits.startsWith('01')) {
    formattedNumber = digits;
  }

  // 1. Check custom Admin Blacklist
  const isBlacklisted = blacklistedNumbers.some(b => {
    const cleanB = (b || '').replace(/\D/g, '');
    if (!cleanB) return false;
    return formattedNumber.includes(cleanB) || cleanB.includes(formattedNumber);
  });

  if (isBlacklisted) {
    return {
      isValid: false,
      formatted: formattedNumber,
      error: 'এই নম্বরটি সিস্টেম অ্যাডমিন দ্বারা নিষিদ্ধ (Blacklisted) করা হয়েছে! এই নম্বর দিয়ে রেজিস্ট্রেশন সম্ভব নয়।'
    };
  }

  // 2. Check Government / Police CUG series
  if (blockGovtSeries) {
    const matchedGovt = GOVT_OFFICIAL_PREFIXES.find(prefix => formattedNumber.startsWith(prefix));
    if (matchedGovt) {
      return {
        isValid: false,
        formatted: formattedNumber,
        isGovtSuspect: true,
        reason: `প্রশাসন বা অফিশিয়াল CUG কোটা সিরিজ (${matchedGovt}) শনাক্ত হয়েছে`,
        error: 'প্রশাসনিক বা অফিশিয়াল সিইউজি (Official CUG) মোবাইল নম্বর দিয়ে এই পোর্টালে রেজিস্ট্রেশন অনুমোদিত নয়।'
      };
    }
  }

  // BD format check: 013, 014, 015, 016, 017, 018, 019
  if (formattedNumber.length === 11 && formattedNumber.startsWith('01')) {
    const operatorDigit = formattedNumber[2];
    if (!['3', '4', '5', '6', '7', '8', '9'].includes(operatorDigit)) {
      return { isValid: false, formatted: '', error: 'বাংলাদেশের সঠিক মোবাইল অপারেটর কোড দিন (যেমন: 017, 018, 019, 016, 015, 013, 014)' };
    }
    return { isValid: true, formatted: formattedNumber };
  }

  // If international (+ followed by 10-15 digits)
  if (raw.startsWith('+') && digits.length >= 10 && digits.length <= 15) {
    return { isValid: true, formatted: '+' + digits };
  }

  return { isValid: false, formatted: '', error: '১১ ডিজিটের আসল ও সচল হোয়াটসঅ্যাপ নম্বর দিন (যেমন: 017xxxxxxxx)।' };
};

export const Login: React.FC<LoginProps> = ({ onLogin, globalSettings }) => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [showVerification, setShowVerification] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isAdminRoute, setIsAdminRoute] = useState(false);
  const [pendingProfile, setPendingProfile] = useState<any>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Phone / WhatsApp Verification Suite States (Firebase Phone Auth)
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [phoneConfirmationResult, setPhoneConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [enteredOtp, setEnteredOtp] = useState<string>('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpSuccessMessage, setOtpSuccessMessage] = useState('');
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);

  // Email Verification Suite States (Firebase Auth)
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [verifiedEmailUid, setVerifiedEmailUid] = useState<string>('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpSending, setEmailOtpSending] = useState(false);
  const [emailOtpSuccessMessage, setEmailOtpSuccessMessage] = useState('');
  const [emailVerifyCodeInput, setEmailVerifyCodeInput] = useState('');

  const getAdminVerificationPhone = () => {
    const rawNumber = globalSettings?.whatsappSupportNumber || globalSettings?.adminPhoneNumber || globalSettings?.whatsappNotifyNumber || '8801811152997';
    let clean = rawNumber.replace(/\D/g, '');
    if (clean.length === 11 && clean.startsWith('0')) {
      clean = '88' + clean;
    }
    return clean || '8801811152997';
  };

  useEffect(() => {
    const checkPath = () => {
      const path = window.location.pathname;
      const isAdmin = path === '/secure-node-portal-v1x9k';
      setIsAdminRoute(isAdmin);
      if (isAdmin) {
        setIsLogin(true);
      }
    };

    checkPath();
    window.addEventListener('popstate', checkPath);
    return () => window.removeEventListener('popstate', checkPath);
  }, []);

  // Automatically check Firebase email verification status every 3s & on window focus while waiting
  useEffect(() => {
    if (isLogin || !emailOtpSent || isEmailVerified) return;

    let cancelled = false;
    const checkVerifiedStatus = async () => {
      try {
        const cleanEmail = (email || '').trim().toLowerCase();
        const currentUser = auth.currentUser;
        if (currentUser && currentUser.email?.toLowerCase() === cleanEmail) {
          await currentUser.reload();
          if (currentUser.emailVerified && !cancelled) {
            await currentUser.getIdToken(true).catch(() => {});
            setVerifiedEmailUid(currentUser.uid);
            setIsEmailVerified(true);
            setError('');
            setEmailOtpSuccessMessage('আপনার জিমেইল সফলভাবে ফায়ারবেস দিয়ে ভেরিফাইড হয়েছে!');
          }
        }
      } catch {
        // Ignore transient reload errors during polling
      }
    };

    const intervalId = window.setInterval(checkVerifiedStatus, 3000);
    window.addEventListener('focus', checkVerifiedStatus);
    document.addEventListener('visibilitychange', checkVerifiedStatus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', checkVerifiedStatus);
      document.removeEventListener('visibilitychange', checkVerifiedStatus);
    };
  }, [isLogin, emailOtpSent, isEmailVerified, email]);

  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore cleanup error
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  // Convert local BD / international phone number to E.164 format required by Firebase Phone Auth
  const toE164Phone = (formattedPhone: string): string => {
    const trimmed = (formattedPhone || '').trim();
    if (trimmed.startsWith('+')) {
      return '+' + trimmed.replace(/\D/g, '');
    }
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('01')) {
      return `+88${digits}`;
    }
    if (digits.length === 13 && digits.startsWith('8801')) {
      return `+${digits}`;
    }
    return `+${digits}`;
  };

  // Handler to send real SMS OTP via Firebase Phone Authentication
  const handleRequestOtp = async (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    setError('');
    setOtpSuccessMessage('');

    const validation = validateOriginalWhatsApp(
      whatsapp,
      globalSettings.blacklistedNumbers || [],
      globalSettings.blockGovtSeries !== false
    );
    if (!validation.isValid) {
      setError(validation.error || 'সঠিক ফোন / হোয়াটসঅ্যাপ নম্বর দিন');
      return;
    }

    const e164Phone = toE164Phone(validation.formatted);

    // Check if phone number already exists in local cache or Firestore
    try {
      const targetDigits = validation.formatted.replace(/\D/g, '');
      const cached = localStorage.getItem('cached_admin_users');
      if (cached) {
        const usersList = JSON.parse(cached);
        const foundPhone = usersList.find((u: any) => {
          const d = (u.whatsapp || '').replace(/\D/g, '');
          return d && (d === targetDigits || d === e164Phone.replace(/\D/g, '') || d.endsWith(targetDigits));
        });
        if (foundPhone) {
          setError('এই নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে! একই নম্বরে দুটি অ্যাকাউন্ট খোলা যাবে না।');
          return;
        }
      }

      const qPhone = query(collection(db, 'users'), where('whatsapp', '==', validation.formatted));
      const phoneSnap = await getDocs(qPhone);
      if (!phoneSnap.empty) {
        setError('এই নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে! একই নম্বরে দুটি অ্যাকাউন্ট খোলা যাবে না।');
        return;
      }
    } catch (err: any) {
      if (err?.message && err.message.includes('ইতিমধ্যে')) {
        setError(err.message);
        return;
      }
    }

    setOtpSending(true);
    try {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      if (recaptchaContainerRef.current) {
        recaptchaContainerRef.current.innerHTML = '';
      }

      const verifier = new RecaptchaVerifier(auth, 'firebase-recaptcha-container', {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;

      const confirmation = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setPhoneConfirmationResult(confirmation);
      setOtpSent(true);
      setEnteredOtp('');
      setOtpSuccessMessage(`ফায়ারবেস থেকে আপনার নম্বরে (${e164Phone}) ভেরিফিকেশন SMS কোড পাঠানো হয়েছে! মোবাইলে আসা কোডটি নিচের বক্সে লিখে কনফার্ম করুন।`);
    } catch (err: any) {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      if (recaptchaContainerRef.current) {
        recaptchaContainerRef.current.innerHTML = '';
      }

      if (err?.code === 'auth/unauthorized-domain') {
        setError(`ফায়ারবেস কনসোলের Authentication > Settings > Authorized domains এ এই ডোমেইনটি (${window.location.hostname}) অ্যাড করুন।`);
      } else if (err?.code === 'auth/billing-not-enabled') {
        setError('ফায়ারবেস প্রজেক্টে আসল SMS পাঠাতে Firebase Console-এ Blaze প্ল্যান চালু করতে হবে (অথবা টেস্ট নম্বর ব্যবহার করুন)।');
      } else if (err?.code === 'auth/operation-not-allowed') {
        setError('ফায়ারবেস কনসোলে Phone Authentication সঠিকভাবে চালু নেই বা এই দেশের SMS রিজিওন ব্লক করা আছে।');
      } else if (err?.code === 'auth/too-many-requests' || err?.code === 'auth/quota-exceeded') {
        setError('অনেকবার SMS পাঠানো হয়েছে বা দৈনিক লিমিট শেষ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।');
      } else if (err?.code === 'auth/invalid-phone-number') {
        setError('ফোন নম্বরটি সঠিক ফরম্যাটে নেই (উদাহরণ: 017XXXXXXXX বা +88017XXXXXXXX)।');
      } else if (err?.code === 'auth/captcha-check-failed') {
        setError('reCAPTCHA যাচাই সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      } else {
        setError(err?.message || 'ফায়ারবেস থেকে ফোনে SMS কোড পাঠাতে সমস্যা হয়েছে।');
      }
    } finally {
      setOtpSending(false);
    }
  };

  // Handler to confirm entered Firebase SMS OTP
  const handleConfirmOtp = async (e: React.MouseEvent) => {
    e.preventDefault();
    setError('');
    const code = (enteredOtp || '').trim();
    if (!phoneConfirmationResult) {
      setError('প্রথমে "ফায়ারবেস দিয়ে SMS OTP পাঠান" বাটনে ক্লিক করে কোড নিন।');
      return;
    }
    if (!code || code.length < 4) {
      setError('আপনার ফোনে আসা ৬ ডিজিটের ভেরিফিকেশন SMS কোডটি লিখুন।');
      return;
    }

    setOtpSending(true);
    try {
      await phoneConfirmationResult.confirm(code);
      setIsPhoneVerified(true);
      setOtpSuccessMessage('আপনার ফোন নম্বর ফায়ারবেস SMS OTP দিয়ে সফলভাবে ভেরিফাইড হয়েছে!');
    } catch (err: any) {
      if (err?.code === 'auth/invalid-verification-code') {
        setError('ভুল OTP কোড! আপনার ফোনে আসা সঠিক ৬ ডিজিটের ফায়ারবেস কোডটি লিখুন।');
      } else if (err?.code === 'auth/code-expired') {
        setError('OTP কোডটির মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে পুনরায় SMS OTP পাঠান।');
      } else {
        setError(err?.message || 'ফোন ভেরিফিকেশন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setOtpSending(false);
    }
  };

  // Handler to send real Firebase Email Verification link to Gmail
  const handleRequestEmailOtp = async (e: React.MouseEvent) => {
    e.preventDefault();
    setError('');
    setEmailOtpSuccessMessage('');
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('অনুগ্রহ করে একটি সঠিক ইমেইল অ্যাড্রেস লিখুন।');
      return;
    }

    // Check disposable email domains
    const disposableDomains = ['tempmail.com', 'mailinator.com', '10minutemail.com', 'guerrillamail.com', 'yopmail.com', 'dispostable.com', 'trashmail.com', 'temp-mail.org', 'fakeinbox.com'];
    const domain = cleanEmail.split('@')[1];
    if (disposableDomains.includes(domain)) {
      setError('টেম্পোরারি বা ফেক ইমেইল ডোমেইন ব্যবহার করা নিষিদ্ধ! আসল জিমেইল বা ইমেইল দিন।');
      return;
    }

    if (!password || password.length < 6) {
      setError('জিমেইল ভেরিফাই করার আগে উপরের বক্সে কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড লিখুন।');
      return;
    }

    setEmailOtpSending(true);
    let firestoreCheckSucceeded = false;
    let existsInFirestore = false;

    // 1. Check local cache + Firestore for duplicate email
    try {
      const cached = localStorage.getItem('cached_admin_users');
      if (cached) {
        const usersList = JSON.parse(cached);
        const foundEmail = usersList.find((u: any) => (u.email || '').trim().toLowerCase() === cleanEmail);
        if (foundEmail) {
          setError('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।');
          setEmailOtpSending(false);
          return;
        }
      }

      const qEmail = query(collection(db, 'users'), where('email', '==', cleanEmail));
      const emailSnap = await getDocs(qEmail);
      firestoreCheckSucceeded = true;
      if (!emailSnap.empty) {
        existsInFirestore = true;
      } else if (email.trim() !== cleanEmail) {
        const qEmailExact = query(collection(db, 'users'), where('email', '==', email.trim()));
        const exactSnap = await getDocs(qEmailExact);
        if (!exactSnap.empty) existsInFirestore = true;
      }

      if (existsInFirestore) {
        setError('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।');
        setEmailOtpSending(false);
        return;
      }
    } catch (e: any) {
      if (e?.message && e.message.includes('ইতিমধ্যে')) {
        setError(e.message);
        setEmailOtpSending(false);
        return;
      }
    }

    // 2. Send verification email directly from Firebase Authentication
    try {
      if (auth.currentUser && auth.currentUser.email?.toLowerCase() === cleanEmail) {
        await auth.currentUser.reload();
        if (auth.currentUser.emailVerified) {
          if (firestoreCheckSucceeded && !existsInFirestore) {
            setVerifiedEmailUid(auth.currentUser.uid);
            setIsEmailVerified(true);
            setEmailOtpSuccessMessage('আপনার জিমেইল সফলভাবে ফায়ারবেস দিয়ে ভেরিফাইড হয়েছে!');
            setEmailOtpSending(false);
            return;
          }
          setError('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অনুগ্রহ করে লগইন করুন।');
          setEmailOtpSending(false);
          return;
        }
        await sendEmailVerification(auth.currentUser);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await sendEmailVerification(cred.user);
      }

      setEmailOtpSent(true);
      setEmailOtpSuccessMessage(`ফায়ারবেস থেকে আপনার জিমেইলে (${cleanEmail}) ভেরিফিকেশন মেসেজ পাঠানো হয়েছে! জিমেইল ইনবক্স/Spam থেকে লিংকে ক্লিক করুন অথবা লিংক/কোড কপি করে নিচের বক্সে পেস্ট করে যাচাই করুন।`);
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
          await cred.user.reload();
          if (cred.user.emailVerified) {
            if (firestoreCheckSucceeded && !existsInFirestore) {
              setVerifiedEmailUid(cred.user.uid);
              setIsEmailVerified(true);
              setEmailOtpSuccessMessage('আপনার জিমেইল সফলভাবে ফায়ারবেস দিয়ে ভেরিফাইড হয়েছে!');
              setEmailOtpSending(false);
              return;
            }
            await signOut(auth).catch(() => {});
            setError('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে! অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।');
          } else {
            await sendEmailVerification(cred.user);
            setEmailOtpSent(true);
            setEmailOtpSuccessMessage(`ফায়ারবেস থেকে আপনার জিমেইলে (${cleanEmail}) ভেরিফিকেশন মেসেজ পাঠানো হয়েছে! জিমেইল ইনবক্স/Spam থেকে লিংকে ক্লিক করুন অথবা লিংক/কোড কপি করে নিচের বক্সে পেস্ট করে যাচাই করুন।`);
          }
        } catch {
          setError('এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট খোলা রয়েছে! অন্য ইমেইল ব্যবহার করুন অথবা লগইন করুন।');
        }
      } else if (err?.code === 'auth/operation-not-allowed') {
        setError('ফায়ারবেস কনসোলে Email/Password সাইন-ইন চালু করা নেই। অনুগ্রহ করে Firebase Console > Authentication > Sign-in method থেকে Email/Password চালু করুন।');
      } else if (err?.code === 'auth/too-many-requests') {
        setError('অনেকবার চেষ্টা করা হয়েছে! অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।');
      } else if (err?.code === 'auth/invalid-email') {
        setError('সঠিক জিমেইল / ইমেইল অ্যাড্রেস লিখুন।');
      } else if (err?.code === 'auth/weak-password') {
        setError('পাসওয়ার্ডটি কমপক্ষে ৬ অক্ষরের হতে হবে।');
      } else {
        setError(err?.message || 'ফায়ারবেস থেকে ইমেইল পাঠাতে সমস্যা হয়েছে।');
      }
    } finally {
      setEmailOtpSending(false);
    }
  };

  // Extract oobCode from a Firebase verification URL or raw oobCode string
  const extractOobCode = (rawInput: string): string => {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return '';
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const parsed = new URL(trimmed);
        const codeParam = parsed.searchParams.get('oobCode');
        if (codeParam) return codeParam.trim();
      }
    } catch {
      // Fallback to regex parsing
    }
    const match = trimmed.match(/[?&]oobCode=([^&\s]+)/);
    if (match && match[1]) {
      return decodeURIComponent(match[1]).trim();
    }
    return trimmed;
  };

  // Handler to verify Firebase Email status (supports both clicked link refresh & pasted verification link/oobCode)
  const handleConfirmEmailOtp = async (e: React.MouseEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) {
      setError('অনুগ্রহ করে আপনার ইমেইল লিখুন।');
      return;
    }

    setEmailOtpSending(true);
    try {
      // 1. If the user pasted a Firebase verification link or oobCode from Gmail, apply it directly on Firebase Auth
      const pastedCode = extractOobCode(emailVerifyCodeInput);
      let codeInvalidError: string | null = null;
      if (pastedCode) {
        try {
          await applyActionCode(auth, pastedCode);
        } catch (codeErr: any) {
          // If the user already clicked the link in Gmail, applyActionCode throws invalid-action-code,
          // so we still check currentUser.emailVerified right below before reporting an error.
          if (codeErr?.code === 'auth/expired-action-code') {
            codeInvalidError = 'ভেরিফিকেশন লিংক/কোডটির মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে নতুন করে পাঠান।';
          } else if (codeErr?.code === 'auth/invalid-action-code') {
            codeInvalidError = 'ভুল বা পূর্বে ব্যবহৃত ভেরিফিকেশন লিংক/কোড।';
          } else {
            codeInvalidError = codeErr?.message || 'কোড যাচাই করতে সমস্যা হয়েছে।';
          }
        }
      }

      // 2. Ensure we have an up-to-date Firebase Auth user session (re-authenticate if page/iframe refreshed)
      let currentUser = auth.currentUser;
      if (!currentUser || currentUser.email?.toLowerCase() !== cleanEmail) {
        if (password && password.length >= 6) {
          try {
            const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
            currentUser = cred.user;
          } catch {
            // Keep null if password/account mismatch
          }
        }
      }

      if (!currentUser || currentUser.email?.toLowerCase() !== cleanEmail) {
        if (codeInvalidError) {
          setError(codeInvalidError);
        } else {
          setError('প্রথমে "জিমেইলে ভেরিফিকেশন লিংক পাঠান" বাটনে ক্লিক করুন।');
        }
        return;
      }

      // 3. Force reload & fresh ID token from Firebase servers so emailVerified updates immediately
      await currentUser.reload();
      await currentUser.getIdToken(true).catch(() => {});

      if (currentUser.emailVerified) {
        setVerifiedEmailUid(currentUser.uid);
        setIsEmailVerified(true);
        setEmailOtpSuccessMessage('আপনার জিমেইল সফলভাবে ফায়ারবেস দিয়ে ভেরিফাইড হয়েছে!');
      } else {
        setError(
          codeInvalidError ||
          'আপনার জিমেইলটি এখনো ভেরিফাই হয়নি! জিমেইলে যাওয়া ফায়ারবেস লিংকে ক্লিক করুন অথবা লিংকটি কপি করে উপরের বক্সে পেস্ট করে "ভেরিফিকেশন যাচাই করুন" বাটনে চাপ দিন।'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'ভেরিফিকেশন যাচাই করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setEmailOtpSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isLogin) {
        const cleanEmail = email.trim();
        const lowerEmail = cleanEmail.toLowerCase();
        
        // 1. Verify in Firestore (search both lowercase and original)
        let profileData: any = null;
        const qLower = query(collection(db, 'users'), where('email', '==', lowerEmail));
        const snapLower = await getDocs(qLower);

        if (!snapLower.empty) {
          profileData = snapLower.docs[0].data();
        } else {
          const qExact = query(collection(db, 'users'), where('email', '==', cleanEmail));
          const snapExact = await getDocs(qExact);
          if (!snapExact.empty) {
            profileData = snapExact.docs[0].data();
          }
        }
        
        if (!profileData) {
          throw new Error('এই ইমেইল দিয়ে কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি। অনুগ্রহ করে সাইন আপ করুন।');
        }

        // Check if user's phone or email is blacklisted
        const isUserBlacklisted = (globalSettings.blacklistedNumbers || []).some(b => {
          const cleanB = (b || '').replace(/\D/g, '');
          const cleanU = (profileData.whatsapp || '').replace(/\D/g, '');
          return cleanB && cleanU && (cleanU.includes(cleanB) || cleanB.includes(cleanU));
        });

        if (isUserBlacklisted || profileData.isBlocked) {
          throw new Error('আপনার অ্যাকাউন্ট বা নম্বরটি অ্যাডমিন কর্তৃক ব্যান/ব্লকলিস্ট করা হয়েছে।');
        }
        
        if (profileData.password && profileData.password !== password) {
          throw new Error('পাসওয়ার্ড ভুল হয়েছে! সঠিক পাসওয়ার্ড দিয়ে পুনরায় চেষ্টা করুন।');
        }

        if (isAdminRoute && profileData.role !== 'admin') {
          throw new Error('অ্যাক্সেস অস্বীকার করা হয়েছে! শুধুমাত্র অ্যাডমিন লগইন করতে পারবেন।');
        }

        // Check if regular user account is pending admin approval
        const isUserApproved = profileData.role === 'admin' || profileData.isApproved === true;
        if (!isUserApproved) {
          setPendingProfile(profileData);
          setShowVerification(true);
          setError('');
          setLoading(false);
          return;
        }

        localStorage.setItem('demo_session', JSON.stringify({ user: profileData, profile: profileData }));
        onLogin(profileData, profileData);
      } else {
        // Enforce strict WhatsApp validation
        const phoneValidation = validateOriginalWhatsApp(
          whatsapp,
          globalSettings.blacklistedNumbers || [],
          globalSettings.blockGovtSeries !== false
        );
        if (!phoneValidation.isValid) {
          throw new Error(phoneValidation.error || 'সঠিক হোয়াটসঅ্যাপ নম্বর দিন');
        }

        // Enforce Phone & Email Verification requirement
        if (!isPhoneVerified) {
          throw new Error('রেজিস্ট্রেশনের আগে আপনার ফোন নম্বরটি ফায়ারবেস SMS OTP দিয়ে ভেরিফাই করতে হবে।');
        }
        if (!isEmailVerified) {
          throw new Error('রেজিস্ট্রেশনের আগে আপনার জিমেইলটি ফায়ারবেস দিয়ে ভেরিফাই করতে হবে। নিচে থাকা "জিমেইলে ভেরিফিকেশন লিংক পাঠান" বাটনে চাপ দিয়ে ভেরিফাই করুন।');
        }

        const cleanEmail = email.trim().toLowerCase();
        
        // 1. Check local cache first (robust fallback)
        try {
          const cached = localStorage.getItem('cached_admin_users');
          if (cached) {
            const usersList = JSON.parse(cached);
            const foundEmail = usersList.find((u: any) => (u.email || '').toLowerCase() === cleanEmail);
            if (foundEmail) {
              throw new Error('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।');
            }
            const foundPhone = usersList.find((u: any) => (u.whatsapp || '').replace(/\D/g, '') === phoneValidation.formatted.replace(/\D/g, ''));
            if (foundPhone) {
              throw new Error('এই হোয়াটসঅ্যাপ নম্বর দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে! একই নম্বরে দুটি অ্যাকাউন্ট খোলা যাবে না।');
            }
          }
        } catch (e: any) {
          if (e.message && e.message.includes('ইতিমধ্যে')) throw e;
        }

        // 2. Check if email already used in Firestore
        try {
          const qEmail = query(collection(db, 'users'), where('email', '==', cleanEmail));
          const emailSnap = await getDocs(qEmail);
          if (!emailSnap.empty) {
            throw new Error('এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।');
          }

          // Check if WhatsApp number already used by another user
          const qPhone = query(collection(db, 'users'), where('whatsapp', '==', phoneValidation.formatted));
          const phoneSnap = await getDocs(qPhone);
          if (!phoneSnap.empty) {
            throw new Error('এই হোয়াটসঅ্যাপ নম্বর দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে! একই নম্বরে দুটি অ্যাকাউন্ট খোলা যাবে না।');
          }
        } catch (err: any) {
          if (err.message && err.message.includes('ইতিমধ্যে')) throw err;
        }

        // Capture device & client environment metadata for administration scrutiny
        const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
        const deviceType = isMobile ? 'Mobile' : 'Desktop / PC';
        
        // Check IP metadata (non-blocking lookup)
        let clientIp = '';
        let clientIsp = '';
        try {
          const ipRes = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
          const ipJson = await ipRes.json();
          clientIp = ipJson.ip || '';
        } catch {
          // silently handle offline or adblock
        }

        // Flag if client is using suspicious government ISP keywords
        const isGovtSuspect = phoneValidation.isGovtSuspect || false;

        // Create a new user profile in Firestore with pending approval
        const newUserId = verifiedEmailUid
          || ((auth.currentUser && auth.currentUser.email?.toLowerCase() === cleanEmail)
            ? auth.currentUser.uid
            : doc(collection(db, 'users')).id);
        const shortId = Math.floor(100000 + Math.random() * 900000).toString();
        const newProfile = {
          uid: newUserId,
          userId: shortId,
          email: cleanEmail,
          password: password,
          whatsapp: phoneValidation.formatted,
          isWhatsAppVerified: true,
          isEmailVerified: true,
          registrationIp: clientIp,
          registrationDevice: `${deviceType} (${navigator.platform || ''})`,
          isSuspiciousGovt: isGovtSuspect,
          suspiciousReason: phoneValidation.reason || '',
          displayName: cleanEmail.split('@')[0] || 'User',
          photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanEmail.split('@')[0] || 'User')}&background=random`,
          role: 'user',
          balance: 0,
          isPremium: false,
          isVerified: false,
          isApproved: false, // Must be approved by admin in Admin Panel
          createdAt: new Date()
        };

        // Immediately persist to Firestore so it shows up in Admin Panel "ইউজার অ্যাপ্রুভ" tab!
        await setDoc(doc(db, 'users', newUserId), newProfile);
        await signOut(auth).catch(() => {});

        setPendingProfile(newProfile);
        setShowVerification(true);
        setLoading(false);

        // Auto trigger WhatsApp message to admin with the requested text format
        const waMsg = `Hello, I want to activate my account. My email: ${newProfile.email} User ID: ${newProfile.userId}`;
        const waUrl = `https://wa.me/${getAdminVerificationPhone()}?text=${encodeURIComponent(waMsg)}`;
        try {
          window.open(waUrl, '_blank');
        } catch {
          // If popup is blocked, the user can click the button
        }
      }
    } catch (err: any) {
      console.error('Simulated Auth error:', err);
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 relative">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="flex flex-col items-center justify-center mx-auto mb-6">
              <Logo className="w-16 h-16 mb-2" src={globalSettings.logoUrl} />
              <div className="flex flex-col items-center text-center">
                <span className="text-2xl font-black tracking-tight text-slate-900 leading-none mt-1">{globalSettings.siteName || 'ALL SERVICES'}</span>
                <span className="text-xs font-bold tracking-widest text-slate-500 uppercase mt-1">{globalSettings.siteDescription || 'PLATFORM'}</span>
              </div>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {showVerification && pendingProfile
                ? 'অ্যাকাউন্ট স্ট্যাটাস'
                : (isAdminRoute ? 'Admin Panel' : (isLogin ? 'Welcome' : 'Create Account'))}
            </h1>
            <p className="text-sm text-slate-500">
              {showVerification && pendingProfile
                ? 'অ্যাকাউন্ট অনুমোদন তথ্য ও নির্দেশনাবলী'
                : (isAdminRoute ? 'Login to Admin Panel' : (isLogin ? 'Login to your account' : 'Provide information to create a new account'))}
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm text-center">
              {error}
            </div>
          )}

          {showVerification && pendingProfile ? (
            <div className="space-y-4 text-center">
              {/* Notice Card with exact user requested text */}
              <div className="p-5 bg-amber-50 border-2 border-amber-300 rounded-2xl text-amber-950 text-left space-y-3 shadow-md">
                <div className="flex items-center gap-2 text-amber-800 font-bold text-base">
                  <Clock className="w-5 h-5 text-amber-600 flex-shrink-0 animate-spin" />
                  <span>অ্যাকাউন্ট পেন্ডিং রয়েছে</span>
                </div>
                
                {/* User's verbatim requested message */}
                <div className="p-3.5 bg-amber-100/90 border border-amber-300 rounded-xl text-amber-900 font-bold text-sm leading-relaxed">
                  অ্যাকাউন্ট পেন্ডিং রয়েছে, সেক্ষেত্রে আপনার সাইটটি ডেক্সটপে সেভ করে রাখুন বা মোবাইল ফোনে অ্যাপস নামিয়ে রাখুন।
                </div>

                <p className="text-xs text-amber-800 leading-relaxed font-medium">
                  অ্যাডমিন আপনার অ্যাকাউন্ট অনুমোদন (Approve) করার সাথে সাথে আপনি সরাসরি লগইন করতে পারবেন।
                </p>

                {/* Specific instructions requested by the user */}
                <div className="bg-white p-3.5 rounded-xl border border-amber-200 space-y-3 text-xs text-slate-700 shadow-sm">
                  <div className="flex items-start gap-2.5">
                    <Monitor className="w-4 h-4 text-indigo-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-indigo-900">ডেস্কটপ ব্যবহারকারী:</span>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        সাইটটি পরবর্তীতে সহজে পাওয়ার জন্য <strong className="text-slate-900">ডেক্সটপে সেভ করে রাখুন</strong> অথবা বুকমার্ক করুন (<kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">Ctrl + D</kbd>)।
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-2.5 flex items-start gap-2.5">
                    <Smartphone className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <div className="w-full">
                      <span className="font-bold text-emerald-900">মোবাইল ফোন ব্যবহারকারী:</span>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        <strong className="text-slate-900">মোবাইল ফোন এ অ্যাপস নামিয়ে রাখুন</strong> যাতে সহজে যেকোনো সময় ব্যবহার করতে পারেন।
                      </p>
                      {globalSettings?.apkLink && (
                        <a
                          href={globalSettings.apkLink}
                          download
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 transition-colors shadow-sm"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>অ্যাপস ডাউনলোড করুন (APK)</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* User Credentials Summary */}
                <div className="bg-white/80 p-3 rounded-xl border border-amber-200 text-xs space-y-1.5 font-mono">
                  <p className="flex justify-between items-center">
                    <span className="text-slate-600 font-sans">ইমেইল:</span>
                    <span className="font-bold text-slate-900">{pendingProfile.email}</span>
                  </p>
                  <p className="flex justify-between items-center">
                    <span className="text-slate-600 font-sans">ইউজার আইডি:</span>
                    <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">{pendingProfile.userId}</span>
                  </p>
                  <p className="flex justify-between items-center">
                    <span className="text-slate-600 font-sans">হোয়াটসঅ্যাপ:</span>
                    <span className="font-bold text-slate-900">{pendingProfile.whatsapp}</span>
                  </p>
                </div>
              </div>

              {/* WhatsApp Activation Button */}
              <a
                href={`https://wa.me/${getAdminVerificationPhone()}?text=${encodeURIComponent(`Hello, I want to activate my account. My email: ${pendingProfile.email} User ID: ${pendingProfile.userId}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-all shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 text-sm active:scale-95"
              >
                <MessageSquare className="w-4 h-4" />
                <span>অ্যাকাউন্ট চালু করতে অ্যাডমিনকে মেসেজ দিন</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  setIsLogin(true);
                  setShowVerification(false);
                  setError('');
                }}
                className="text-xs text-slate-500 hover:text-indigo-600 transition-colors block w-full text-center pt-1"
              >
                লগইন ফর্মে ফিরে যান
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">{isAdminRoute ? 'Email' : 'Email Address'}</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-5 w-5 text-slate-400" />
                  </div>
                  <input
                    type="email"
                    value={email || ''}
                    disabled={!isLogin && isEmailVerified}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (!isLogin) {
                        setIsEmailVerified(false);
                        setEmailOtpSent(false);
                        setEmailOtpSuccessMessage('');
                      }
                    }}
                    className={`w-full bg-white border rounded-xl pl-10 pr-4 py-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all ${
                      !isLogin && isEmailVerified ? 'border-emerald-400 bg-emerald-50/30' : 'border-slate-300'
                    }`}
                    placeholder={isAdminRoute ? "secure.node.admin@gmail.com" : "you@example.com"}
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">{isAdminRoute ? 'Password' : 'Password'}</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-slate-400" />
                  </div>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password || ''}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl pl-10 pr-12 py-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                    placeholder="••••••••"
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors focus:outline-none"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              {!isLogin && !isAdminRoute && (
                <div className="space-y-4">
                  {/* Phone / WhatsApp Verification Box (Firebase Phone Auth) */}
                  <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                  <div className="flex justify-between items-center">
                    <label className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <span>হোয়াটসঅ্যাপ / ফোন নম্বর (ফায়ারবেস SMS)</span>
                      {isPhoneVerified && (
                        <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-300">
                          <Check className="w-3 h-3 text-emerald-600 stroke-[3]" /> ভেরিফাইড
                        </span>
                      )}
                    </label>
                    <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      আসল নম্বর আবশ্যক
                    </span>
                  </div>

                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <svg className="h-5 w-5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </div>
                    <input
                      type="tel"
                      value={whatsapp || ''}
                      disabled={isPhoneVerified}
                      onChange={(e) => {
                        setWhatsapp(e.target.value);
                        setIsPhoneVerified(false);
                        setOtpSent(false);
                        setPhoneConfirmationResult(null);
                        setEnteredOtp('');
                        setOtpSuccessMessage('');
                      }}
                      className={`w-full bg-white border rounded-xl pl-10 pr-4 py-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all ${
                        isPhoneVerified ? 'border-emerald-400 bg-emerald-50/30' : 'border-slate-300'
                      }`}
                      placeholder="017XXXXXXXX"
                      required
                    />
                  </div>

                  {/* Invisible reCAPTCHA container for Firebase Phone Auth */}
                  <div id="firebase-recaptcha-container" ref={recaptchaContainerRef} />

                  {otpSuccessMessage && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                      <span>{otpSuccessMessage}</span>
                    </div>
                  )}

                  {/* Firebase SMS OTP Verification Actions */}
                  {!isPhoneVerified ? (
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        onClick={handleRequestOtp}
                        disabled={otpSending || !whatsapp}
                        className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-60"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {otpSending
                            ? 'পাঠানো হচ্ছে...'
                            : (otpSent ? 'পুনরায় SMS OTP পাঠান' : 'ফায়ারবেস দিয়ে SMS OTP পাঠান')}
                        </span>
                      </button>

                      {/* 6-digit SMS OTP Code Entry input field */}
                      {otpSent && (
                        <div className="p-3 bg-white border border-emerald-200 rounded-xl space-y-2">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                            <span>ফায়ারবেস থেকে আসা ৬ ডিজিটের SMS কোডটি লিখুন:</span>
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              maxLength={6}
                              value={enteredOtp}
                              onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, ''))}
                              placeholder="যেমন: 123456"
                              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-center text-sm font-mono font-bold tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={handleConfirmOtp}
                              disabled={otpSending}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition-colors flex items-center gap-1 disabled:opacity-60"
                            >
                              <span>{otpSending ? 'যাচাই...' : 'কনফার্ম'}</span>
                            </button>
                          </div>
                          <p className="text-[10px] text-slate-500">
                            আপনার মোবাইল নম্বরে ফায়ারবেস থেকে পাঠানো ৬ সংখ্যার SMS কোড দিয়ে কনফার্ম করুন।
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">
                      <span className="font-semibold flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-emerald-600" />
                        নম্বর ফায়ারবেস SMS দিয়ে ভেরিফাইড!
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPhoneVerified(false);
                          setOtpSent(false);
                          setPhoneConfirmationResult(null);
                          setEnteredOtp('');
                          setOtpSuccessMessage('');
                        }}
                        className="text-[11px] text-emerald-700 underline font-medium hover:text-emerald-900"
                      >
                        পরিবর্তন করুন
                      </button>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 leading-tight">
                    ভুল বা ফেক নম্বর দিয়ে রেজিস্টার করা যাবে না। ফায়ারবেস SMS ভেরিফিকেশন সম্পন্ন করলেই সাইন আপ হবে।
                  </p>
                </div>

                {/* Email Verification Box (Firebase Auth) */}
                <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                  <div className="flex justify-between items-center">
                    <label className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <span>ইমেইল ভেরিফিকেশন (ফায়ারবেস)</span>
                      {isEmailVerified && (
                        <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-300">
                          <Check className="w-3 h-3 text-emerald-600 stroke-[3]" /> ভেরিফাইড
                        </span>
                      )}
                    </label>
                    <span className="text-[10px] text-indigo-700 font-semibold bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                      আসল জিমেইল আবশ্যক
                    </span>
                  </div>

                  {emailOtpSuccessMessage && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                      <span>{emailOtpSuccessMessage}</span>
                    </div>
                  )}

                  {!isEmailVerified ? (
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        onClick={handleRequestEmailOtp}
                        disabled={emailOtpSending || !email}
                        className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-60"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>
                          {emailOtpSending
                            ? 'পাঠানো হচ্ছে...'
                            : (emailOtpSent ? 'পুনরায় ভেরিফিকেশন লিংক পাঠান' : 'জিমেইলে ভেরিফিকেশন লিংক পাঠান')}
                        </span>
                      </button>

                      {emailOtpSent && (
                        <div className="p-3 bg-white border border-indigo-200 rounded-xl space-y-2.5">
                          <p className="text-xs font-medium text-slate-700 leading-relaxed">
                            ১. আপনার জিমেইল ইনবক্স (বা Spam ফোল্ডার) থেকে ফায়ারবেসের পাঠানো লিংকে ক্লিক করুন (অটোমেটিক যাচাই হবে)।<br />
                            ২. অথবা লিংক/ভেরিফিকেশন কোড কপি করে নিচের বক্সে পেস্ট করুন:
                          </p>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                              <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                              <span>ফায়ারবেস লিংক বা কোড পেস্ট করুন (ঐচ্ছিক):</span>
                            </label>
                            <input
                              type="text"
                              value={emailVerifyCodeInput}
                              onChange={(e) => setEmailVerifyCodeInput(e.target.value)}
                              placeholder="জিমেইল থেকে কপি করা লিংক বা oobCode পেস্ট করুন..."
                              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleConfirmEmailOtp}
                            disabled={emailOtpSending}
                            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                          >
                            <CheckCircle className="w-4 h-4" />
                            <span>{emailOtpSending ? 'যাচাই হচ্ছে...' : 'ভেরিফিকেশন যাচাই করুন'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">
                      <span className="font-semibold flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-emerald-600" />
                        ইমেইল ফায়ারবেস দিয়ে সফলভাবে ভেরিফাইড!
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEmailVerified(false);
                          setEmailOtpSent(false);
                          setEmailOtpSuccessMessage('');
                          setEmailVerifyCodeInput('');
                          signOut(auth).catch(() => {});
                        }}
                        className="text-[11px] text-emerald-700 underline font-medium hover:text-emerald-900"
                      >
                        পরিবর্তন করুন
                      </button>
                    </div>
                  )}
                </div>
              </div>
              )}

              <button 
                type="submit"
                disabled={loading}
                className={`w-full py-3.5 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-lg active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed ${isAdminRoute ? 'bg-rose-500 hover:bg-rose-600 shadow-rose-500/25' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/25'}`}
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    {isAdminRoute ? null : <LogIn className="w-5 h-5" />}
                    {isAdminRoute ? 'Login' : (isLogin ? 'Login' : 'Sign Up')}
                  </>
                )}
              </button>
            </form>
          )}

          {!isAdminRoute && !showVerification && (
             <div className="text-center pt-2 space-y-4 border-t border-slate-100">
              <button
                onClick={() => {
                  setIsLogin(!isLogin);
                  setError('');
                }}
                className="text-sm text-slate-500 hover:text-indigo-600 transition-colors block w-full"
              >
                {isLogin ? "No account? Sign up" : "Already have an account? Login"}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

