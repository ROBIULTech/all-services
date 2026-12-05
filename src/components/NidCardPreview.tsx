import React, { useEffect, useRef, useState } from 'react';
import bwipjs from 'bwip-js';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Download, Loader2, Printer } from 'lucide-react';
import { Order } from '../types';

export interface NidCardData {
  name?: string;
  nameEn?: string;
  gender?: string;
  father?: string;
  mother?: string;
  nationalId?: string;
  pin?: string;
  dateOfBirth?: string;
  nationality?: string;
  bloodGroup?: string;
  birthPlace?: string;
  nidAddressLine?: string;
  signature?: string;
  photo?: string;
  photoDataUrl?: string;
  signatureDataUrl?: string;
  issueDate?: string;
}

function normalizeNidPayload(raw: any): NidCardData | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    (raw.result && typeof raw.result === 'object' ? raw.result : null) ||
    (raw.data && typeof raw.data === 'object' ? raw.data : null) ||
    raw;

  if (!candidate || typeof candidate !== 'object') return null;
  const hasExplicitNid = Boolean(candidate.nationalId || candidate.nid || candidate.pin);
  if (!hasExplicitNid && (candidate.TIN || candidate.tin || candidate.taxZone || candidate.taxCircle || candidate.zoneAddress)) {
    return null;
  }
  const hasServerCopyOnlyFields = Boolean(
    candidate.voterNo ||
      candidate.voter_no ||
      candidate.voterArea ||
      candidate.voter_area ||
      candidate.birthDay ||
      candidate.birth_day ||
      (candidate.age && !candidate.name && !candidate.father)
  );
  if (hasServerCopyOnlyFields) {
    return null;
  }
  const hasNidFields = Boolean(
    hasExplicitNid ||
      candidate.name ||
      candidate.nameEn ||
      candidate.nidAddressLine
  );
  if (!hasNidFields) return null;

  return {
    name: candidate.name || candidate.nameBn || '',
    nameEn: candidate.nameEn || candidate.name_en || '',
    gender: candidate.gender || '',
    father: candidate.father || candidate.fatherName || '',
    mother: candidate.mother || candidate.motherName || '',
    nationalId: String(candidate.nationalId || candidate.nid || ''),
    pin: String(candidate.pin || ''),
    dateOfBirth: String(candidate.dateOfBirth || candidate.dob || ''),
    nationality: candidate.Nationality || candidate.nationality || 'বাংলাদেশী',
    bloodGroup: candidate.bloodGroup || candidate.blood_group || '',
    birthPlace: candidate.birthPlace || candidate.birth_place || '',
    nidAddressLine: candidate.nidAddressLine || candidate.address || candidate.presentAddress || '',
    signature: candidate.signature || '',
    photo: candidate.photo || '',
    photoDataUrl: candidate.photoDataUrl || '',
    signatureDataUrl: candidate.signatureDataUrl || '',
    issueDate: candidate.issueDate || ''
  };
}

export function extractNidDataFromOrder(order?: Order | null): NidCardData | null {
  if (!order) return null;
  if (
    order.serviceId === 103 ||
    order.serviceId === 114 ||
    order.serviceId === 115 ||
    order.serviceId === 116 ||
    order.serviceId === 112 ||
    order.serviceId === 111 ||
    order.serviceId === 113 ||
    order.serviceId === 102 ||
    /সার্ভার\s*কপি|server\s*copy|ছবি\s*বের\s*করুন/i.test(order.serviceTitle || '')
  ) {
    return null;
  }

  // 1. Check resultFile if it's a JSON data URL
  if (order.resultFile && order.resultFile.startsWith('data:application/json')) {
    try {
      const commaIdx = order.resultFile.indexOf(',');
      if (commaIdx !== -1) {
        const header = order.resultFile.slice(0, commaIdx);
        const body = order.resultFile.slice(commaIdx + 1);
        const jsonText = header.includes(';base64') ? atob(body) : decodeURIComponent(body);
        const parsed = JSON.parse(jsonText);
        const normalized = normalizeNidPayload(parsed);
        if (normalized) return normalized;
      }
    } catch {
      // fallback to order.data
    }
  }

  // 2. Check order.data (may contain "NID: ...\nDOB: ...\n\nAPI Result:\n{...}" or raw JSON)
  if (order.data && typeof order.data === 'string') {
    const firstBrace = order.data.indexOf('{');
    const lastBrace = order.data.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const jsonSlice = order.data.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(jsonSlice);
        const normalized = normalizeNidPayload(parsed);
        if (normalized) return normalized;
      } catch {
        // ignore parse error
      }
    }
  }

  return null;
}

function formatDobEnglish(dob?: string): string {
  if (!dob) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const match = dob.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    const year = match[1];
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = match[3].padStart(2, '0');
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${months[monthIdx]} ${year}`;
    }
  }
  return dob;
}

function toBengaliDigits(input: string): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return input.replace(/\d/g, (d) => bnDigits[Number(d)] || d);
}

function getBengaliIssueDate(issueDate?: string): string {
  if (issueDate) return toBengaliDigits(issueDate);
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return toBengaliDigits(`${dd}/${mm}/${yyyy}`);
}

function resolveProxyImage(url?: string, dataUrl?: string): string {
  if (dataUrl && dataUrl.startsWith('data:')) return dataUrl;
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('/')) return url;
  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

export async function downloadNidCardPdf(containerEl: HTMLElement, nationalId?: string): Promise<void> {
  // Ensure custom Bangla fonts are loaded and ready in browser
  if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
    try {
      await (document as any).fonts.ready;
    } catch {
      // ignore
    }
  }

  // Ensure all images inside the container have finished loading
  const imgs = Array.from(containerEl.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          const timer = setTimeout(resolve, 4000);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
        })
    )
  );

  const canvas = await html2canvas(containerEl, {
    scale: 4,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    scrollX: 0,
    scrollY: 0,
    logging: false
  });

  const imgData = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const marginX = 18;
  const marginY = 18;
  const targetWidth = pageWidth - marginX * 2; // 174mm (physical ~85.5mm per card)
  const targetHeight = (canvas.height * targetWidth) / canvas.width;

  pdf.addImage(imgData, 'PNG', marginX, marginY, targetWidth, targetHeight);
  const safeId = (nationalId || 'card').replace(/[^a-zA-Z0-9_-]/g, '');
  pdf.save(`nid-${safeId}.pdf`);
}

interface NidCardPreviewProps {
  data: NidCardData;
  autoDownload?: boolean;
  onDownloadComplete?: () => void;
}

export const NidCardPreview: React.FC<NidCardPreviewProps> = ({
  data,
  autoDownload = false,
  onDownloadComplete
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const barcodeCanvasRef = useRef<HTMLCanvasElement>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [sigFailed, setSigFailed] = useState(false);
  const autoDownloadedRef = useRef(false);

  const photoSrc = resolveProxyImage(data.photo, data.photoDataUrl);
  const sigSrc = resolveProxyImage(data.signature, data.signatureDataUrl);
  const rawAddress = (data.nidAddressLine || '').trim();
  const cleanAddress = rawAddress.replace(/^(ঠিকানা|ঠিকানা\s*:)\s*/, '').trim();
  const addressFontSize = cleanAddress.length > 140 ? '7.8px' : cleanAddress.length > 105 ? '8.5px' : '9.2px';

  useEffect(() => {
    setPhotoFailed(false);
    setSigFailed(false);
  }, [data.photo, data.signature]);

  // Render authentic PDF417 barcode onto canvas
  useEffect(() => {
    const canvas = barcodeCanvasRef.current;
    if (!canvas) return;
    const barcodePayload = `<pin>${data.pin || data.nationalId || ''}</pin><name>${(data.nameEn || '').toUpperCase()}</name><DOB>${formatDobEnglish(data.dateOfBirth)}</DOB><FP></FP><F>Right Index</F><TYPE>A</TYPE><V>2.0</V>`;
    try {
      bwipjs.toCanvas(canvas, {
        bcid: 'pdf417',
        text: barcodePayload,
        scale: 2,
        height: 9,
        columns: 8,
        eclevel: 3,
        includetext: false
      } as any);
    } catch (err) {
      console.warn('PDF417 barcode render notice:', err);
    }
  }, [data.pin, data.nationalId, data.nameEn, data.dateOfBirth]);

  const handleDownloadPdf = async () => {
    if (!containerRef.current || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await downloadNidCardPdf(containerRef.current, data.nationalId);
      onDownloadComplete?.();
    } catch (err: any) {
      console.error('PDF generation failed:', err);
      alert('PDF ডাউনলোডে সমস্যা হয়েছে, অনুগ্রহ করে প্রিন্ট বাটন থেকে Save as PDF ব্যবহার করুন।');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  useEffect(() => {
    if (autoDownload && !autoDownloadedRef.current) {
      autoDownloadedRef.current = true;
      const timer = setTimeout(() => {
        handleDownloadPdf();
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [autoDownload]);

  const issueDateBn = getBengaliIssueDate(data.issueDate);
  const formattedDob = formatDobEnglish(data.dateOfBirth);

  return (
    <div className="w-full flex flex-col items-center gap-4">
      {/* Floating / Top Action Bar */}
      <div className="no-print w-full flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="text-xs text-slate-600 font-medium">
          অফিশিয়াল স্মার্ট/জাতীয় পরিচয়পত্র কার্ড প্রিভিউ — <strong className="text-slate-900">ID: {data.nationalId || 'N/A'}</strong>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            প্রিন্ট / Save PDF
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-60"
          >
            {isGeneratingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            মূল PDF ডাউনলোড করুন
          </button>
        </div>
      </div>

      {/* Printable & Capturable A4 NID Card Sheet (Strict Hex Colors for html2canvas compatibility) */}
      <div className="w-full overflow-x-auto pb-2 flex justify-center">
        <div
          id="nid-card-container"
          ref={containerRef}
          style={{
            backgroundColor: '#ffffff',
            padding: '10px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'stretch',
            justifyContent: 'center',
            gap: '9px',
            width: '704px',
            minWidth: '704px',
            boxSizing: 'border-box',
            fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', 'Noto Serif Bengali', sans-serif",
            color: '#000000'
          }}
        >
          {/* FRONT SIDE CARD (Exact 240.5pt x 151.94pt * 1.4 = 337px x 213px) */}
          <div
            style={{
              width: '337px',
              height: '213px',
              border: '1.4px solid #000000',
              backgroundColor: '#ffffff',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            {/* Front Header (Exact 64px height matching reference aspect ratio) */}
            <div
              style={{
                height: '64px',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px 5px 7px',
                borderBottom: '1.4px solid #000000',
                backgroundColor: '#ffffff'
              }}
            >
              <img
                src="/nid-assets/govt-seal.png"
                alt="Bangladesh Government Seal"
                style={{ width: '36px', height: '36px', objectFit: 'contain', display: 'block', flexShrink: 0 }}
              />
              <div style={{ flex: 1, textAlign: 'center', lineHeight: 1.15 }}>
                <div
                  style={{
                    fontSize: '16.5px',
                    fontWeight: 400,
                    color: '#000000',
                    lineHeight: 1.15,
                    fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
                  }}
                >
                  গণপ্রজাতন্ত্রী বাংলাদেশ সরকার
                </div>
                <div
                  style={{
                    fontSize: '9.8px',
                    fontWeight: 400,
                    color: '#007a00',
                    fontFamily: 'Arial, Helvetica, sans-serif',
                    whiteSpace: 'nowrap',
                    marginTop: '3px'
                  }}
                >
                  Government of the People&apos;s Republic of Bangladesh
                </div>
                <div style={{ fontSize: '9.6px', fontWeight: 400, marginTop: '2.5px', whiteSpace: 'nowrap' }}>
                  <span style={{ color: '#ff0000', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '9.6px' }}>
                    National ID Card
                  </span>
                  <span style={{ color: '#000000', fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif" }}>
                    {' '}
                    / জাতীয় পরিচয় পত্র
                  </span>
                </div>
              </div>
            </div>

            {/* Front Body (148px height) */}
            <div
              style={{
                flex: 1,
                position: 'relative',
                backgroundColor: '#ffffff'
              }}
            >
              {/* Official Shapla Watermark Image - Richer Golden Shade Centered Behind Text */}
              <img
                src="/nid-assets/shapla-watermark.png"
                alt=""
                style={{
                  position: 'absolute',
                  left: '110px',
                  top: '12px',
                  width: '122px',
                  height: '122px',
                  objectFit: 'contain',
                  pointerEvents: 'none',
                  zIndex: 0,
                  opacity: 1
                }}
              />

              {/* Photo */}
              <div
                style={{
                  position: 'absolute',
                  left: '7px',
                  top: '7px',
                  width: '71px',
                  height: '86px',
                  backgroundColor: 'transparent',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 1
                }}
              >
                {photoSrc && !photoFailed ? (
                  <img
                    src={photoSrc}
                    alt="NID Photo"
                    crossOrigin="anonymous"
                    onError={() => setPhotoFailed(true)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <span style={{ fontSize: '8px', color: '#9ca3af', textAlign: 'center' }}>Photo</span>
                )}
              </div>

              {/* Holder Signature */}
              <div
                style={{
                  position: 'absolute',
                  left: '9px',
                  top: '96px',
                  width: '64px',
                  height: '28px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  zIndex: 1
                }}
              >
                {sigSrc && !sigFailed ? (
                  <img
                    src={sigSrc}
                    alt="Signature"
                    crossOrigin="anonymous"
                    onError={() => setSigFailed(true)}
                    style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                  />
                ) : (
                  <span style={{ fontSize: '8px', color: '#6b7280', fontStyle: 'italic' }}>স্বাক্ষর</span>
                )}
              </div>

              {/* Personal Info Rows with Exact Spacing & Typography */}
              <div
                style={{
                  position: 'absolute',
                  left: '86px',
                  top: '7px',
                  right: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  lineHeight: 1.24,
                  zIndex: 1
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span
                    style={{
                      width: '44px',
                      flexShrink: 0,
                      color: '#000000',
                      fontSize: '12px',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    নাম:
                  </span>
                  <span
                    style={{
                      fontWeight: 700,
                      fontSize: '14.5px',
                      color: '#000000',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    {data.name || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span
                    style={{
                      width: '44px',
                      flexShrink: 0,
                      color: '#000000',
                      fontSize: '10.5px',
                      fontFamily: 'Arial, Helvetica, sans-serif'
                    }}
                  >
                    Name:
                  </span>
                  <span
                    style={{
                      fontWeight: 400,
                      fontSize: '12.5px',
                      color: '#000000',
                      fontFamily: 'Arial, Helvetica, sans-serif'
                    }}
                  >
                    {data.nameEn || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span
                    style={{
                      width: '44px',
                      flexShrink: 0,
                      color: '#000000',
                      fontSize: '11.8px',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    পিতা:
                  </span>
                  <span
                    style={{
                      color: '#000000',
                      fontSize: '11.8px',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    {data.father || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span
                    style={{
                      width: '44px',
                      flexShrink: 0,
                      color: '#000000',
                      fontSize: '11.8px',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    মাতা:
                  </span>
                  <span
                    style={{
                      color: '#000000',
                      fontSize: '11.8px',
                      fontFamily: "'Kalpurush', 'SolaimanLipi', sans-serif"
                    }}
                  >
                    {data.mother || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '5px', alignItems: 'baseline', marginTop: '1px' }}>
                  <span style={{ color: '#000000', fontSize: '10.5px', fontFamily: 'Arial, Helvetica, sans-serif' }}>
                    Date of Birth:
                  </span>
                  <span
                    style={{
                      fontWeight: 400,
                      color: '#ff0000',
                      fontSize: '10.8px',
                      fontFamily: 'Arial, Helvetica, sans-serif'
                    }}
                  >
                    {formattedDob || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span
                    style={{
                      width: '44px',
                      flexShrink: 0,
                      color: '#000000',
                      fontSize: '10.5px',
                      fontFamily: 'Arial, Helvetica, sans-serif'
                    }}
                  >
                    ID NO:
                  </span>
                  <span
                    style={{
                      fontWeight: 700,
                      color: '#ff0000',
                      fontSize: '12px',
                      fontFamily: 'Arial, Helvetica, sans-serif',
                      letterSpacing: '0.2px'
                    }}
                  >
                    {data.nationalId || '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BACK SIDE CARD (Exact 240.5pt x 151.94pt * 1.4 = 337px x 213px) */}
          <div
            style={{
              width: '337px',
              height: '213px',
              border: '1.4px solid #000000',
              backgroundColor: '#ffffff',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            {/* Top Government Property Notice (36px height matching reference) */}
            <div
              style={{
                height: '36px',
                boxSizing: 'border-box',
                padding: '3px 8px',
                borderBottom: '1.4px solid #000000',
                fontSize: '9.3px',
                lineHeight: 1.32,
                color: '#000000',
                display: 'flex',
                alignItems: 'center',
                fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
              }}
            >
              এই কার্ডটি গণপ্রজাতন্ত্রী বাংলাদেশ সরকারের সম্পত্তি। কার্ডটি ব্যবহারকারী ব্যতীত অন্য কোথাও পাওয়া গেলে নিকটস্থ পোস্ট অফিসে জমা দেবার জন্য অনুরোধ করা হলো।
            </div>

            {/* Middle Section: Address + Blood Group / Birth Place / Print Badge (70px height matching reference) */}
            <div
              style={{
                height: '70px',
                boxSizing: 'border-box',
                borderBottom: '1.4px solid #000000',
                padding: '4px 0 0 8px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '2px',
                backgroundColor: '#ffffff'
              }}
            >
              <div
                style={{
                  padding: '0 8px 2px 0',
                  fontSize: addressFontSize,
                  lineHeight: 1.38,
                  color: '#000000',
                  overflow: 'hidden',
                  overflowWrap: 'break-word',
                  wordBreak: 'normal',
                  fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
                }}
              >
                <span>ঠিকানা:</span> {cleanAddress || '-'}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  paddingRight: '0px',
                  marginBottom: '0px',
                  gap: '6px',
                  fontSize: '9.1px',
                  lineHeight: 1.25,
                  color: '#000000',
                  fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'nowrap', paddingBottom: '3px' }}>
                  <span>
                    রক্তের গ্রুপ/
                    <span style={{ fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '8.4px' }}>Blood Group:</span>{' '}
                    <strong style={{ color: '#dc2626' }}>{data.bloodGroup || ''}</strong>
                  </span>
                  <span>
                    জন্মস্থান: <span>{data.birthPlace || '-'}</span>
                  </span>
                </div>
                <img
                  src="/nid-assets/nid-mudron-badge.png"
                  alt="মুদ্রণ: ০১"
                  style={{
                    height: '13px',
                    width: 'auto',
                    display: 'block',
                    flexShrink: 0,
                    alignSelf: 'flex-end'
                  }}
                />
              </div>
            </div>

            {/* Bottom Section: EC Authority Signature + Issue Date + Tall PDF417 Barcode (104px height) */}
            <div
              style={{
                flex: 1,
                padding: '4px 8px 6px 8px',
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                backgroundColor: '#ffffff'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  paddingRight: '6px',
                  color: '#000000'
                }}
              >
                <div>
                  <img
                    src="/nid-assets/ec-signature.png"
                    alt="Authority Signature"
                    style={{
                      width: '36px',
                      height: '22px',
                      objectFit: 'contain',
                      display: 'block',
                      marginLeft: '46px',
                      marginBottom: '1px'
                    }}
                  />
                  <div
                    style={{
                      fontSize: '10.4px',
                      fontWeight: 400,
                      lineHeight: 1.2,
                      fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
                    }}
                  >
                    প্রদানকারী কর্তৃপক্ষের স্বাক্ষর
                  </div>
                </div>
                <div
                  style={{
                    fontSize: '10px',
                    lineHeight: 1.2,
                    paddingBottom: '1px',
                    fontFamily: "'Kalpurush', 'SolaimanLipi', 'Nikosh', sans-serif"
                  }}
                >
                  প্রদানের তারিখ: <span>{issueDateBn}</span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: '#ffffff',
                  marginTop: '3px'
                }}
              >
                <canvas
                  ref={barcodeCanvasRef}
                  style={{
                    width: '100%',
                    height: '45px',
                    display: 'block'
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
