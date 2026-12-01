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
  const hasNidFields = Boolean(
    candidate.nationalId ||
      candidate.nid ||
      candidate.pin ||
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
    scale: 3,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    logging: false
  });

  const imgData = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const marginX = 12;
  const marginY = 14;
  const targetWidth = pageWidth - marginX * 2; // 186mm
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

const BangladeshEmblemSvg: React.FC<{ opacity?: number; size?: number }> = ({ opacity = 1, size = 34 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 100 100"
    style={{ opacity, display: 'block', flexShrink: 0 }}
  >
    <circle cx="50" cy="50" r="46" fill="#ffffff" stroke="#c89d28" strokeWidth="3" />
    <circle cx="50" cy="50" r="41" fill="none" stroke="#15803d" strokeWidth="2.5" strokeDasharray="3 2" />
    <circle cx="50" cy="50" r="32" fill="#dc2626" />
    <path
      d="M47 26 L53 27 L55 34 L62 38 L59 46 L63 54 L58 63 L54 72 L49 71 L46 61 L40 58 L38 48 L42 40 L40 32 Z"
      fill="#facc15"
    />
    <circle cx="32" cy="34" r="2.2" fill="#facc15" />
    <circle cx="68" cy="34" r="2.2" fill="#facc15" />
    <circle cx="32" cy="66" r="2.2" fill="#facc15" />
    <circle cx="68" cy="66" r="2.2" fill="#facc15" />
  </svg>
);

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
        height: 8,
        columns: 9,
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
            padding: '16px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: '14px',
            width: '724px',
            minWidth: '724px',
            boxSizing: 'border-box',
            fontFamily: "'Noto Sans Bengali', 'Hind Siliguri', 'SolaimanLipi', Arial, sans-serif",
            color: '#111827'
          }}
        >
          {/* FRONT SIDE CARD */}
          <div
            style={{
              width: '340px',
              minHeight: '215px',
              border: '1px solid #222222',
              backgroundColor: '#ffffff',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            {/* Front Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 10px 5px 10px',
                borderBottom: '1px solid #374151',
                backgroundColor: '#ffffff'
              }}
            >
              <BangladeshEmblemSvg size={32} />
              <div style={{ flex: 1, textAlign: 'center', lineHeight: 1.25 }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#111827' }}>
                  গণপ্রজাতন্ত্রী বাংলাদেশ সরকার
                </div>
                <div style={{ fontSize: '8.5px', fontWeight: 500, color: '#15803d', marginTop: '1px' }}>
                  Government of the People&apos;s Republic of Bangladesh
                </div>
                <div style={{ fontSize: '8.5px', fontWeight: 700, color: '#dc2626', marginTop: '1px' }}>
                  National ID Card / <span style={{ color: '#dc2626' }}>জাতীয় পরিচয় পত্র</span>
                </div>
              </div>
            </div>

            {/* Front Body */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                padding: '8px 10px',
                gap: '10px',
                position: 'relative',
                backgroundColor: '#ffffff'
              }}
            >
              {/* Subtle Center Watermark */}
              <div
                style={{
                  position: 'absolute',
                  left: '140px',
                  top: '18px',
                  pointerEvents: 'none',
                  zIndex: 0
                }}
              >
                <BangladeshEmblemSvg opacity={0.14} size={116} />
              </div>

              {/* Photo & Signature Column */}
              <div
                style={{
                  width: '72px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '5px',
                  flexShrink: 0,
                  zIndex: 1
                }}
              >
                <div
                  style={{
                    width: '68px',
                    height: '82px',
                    border: '1px solid #d1d5db',
                    backgroundColor: '#f8fafc',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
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

                <div
                  style={{
                    width: '68px',
                    height: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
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
              </div>

              {/* Personal Info Column */}
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3.5px',
                  fontSize: '10px',
                  lineHeight: 1.32,
                  zIndex: 1
                }}
              >
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '40px', flexShrink: 0, color: '#374151', fontSize: '9.5px' }}>নাম:</span>
                  <span style={{ fontWeight: 700, fontSize: '12px', color: '#111827' }}>{data.name || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '40px', flexShrink: 0, color: '#374151', fontSize: '9px' }}>Name:</span>
                  <span style={{ fontWeight: 600, fontSize: '9.8px', color: '#111827', textTransform: 'uppercase' }}>
                    {data.nameEn || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '40px', flexShrink: 0, color: '#374151', fontSize: '9.5px' }}>পিতা:</span>
                  <span style={{ color: '#111827', fontSize: '10px' }}>{data.father || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '40px', flexShrink: 0, color: '#374151', fontSize: '9.5px' }}>মাতা:</span>
                  <span style={{ color: '#111827', fontSize: '10px' }}>{data.mother || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline', marginTop: '2px' }}>
                  <span style={{ color: '#374151', fontSize: '9px' }}>Date of Birth:</span>
                  <span style={{ fontWeight: 700, color: '#dc2626', fontSize: '9.8px' }}>
                    {formattedDob || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ color: '#374151', fontSize: '9px' }}>ID NO:</span>
                  <span style={{ fontWeight: 700, color: '#dc2626', fontSize: '10.8px', letterSpacing: '0.3px' }}>
                    {data.nationalId || '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BACK SIDE CARD */}
          <div
            style={{
              width: '340px',
              minHeight: '215px',
              border: '1px solid #222222',
              backgroundColor: '#ffffff',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              overflow: 'hidden'
            }}
          >
            {/* Top Government Property Notice */}
            <div
              style={{
                padding: '6px 9px',
                borderBottom: '1px solid #374151',
                fontSize: '8.3px',
                lineHeight: 1.35,
                color: '#111827'
              }}
            >
              এই কার্ডটি গণপ্রজাতন্ত্রী বাংলাদেশ সরকারের সম্পত্তি। কার্ডটি ব্যবহারকারী ব্যতীত অন্য কোথাও পাওয়া গেলে নিকটস্থ পোস্ট অফিসে জমা দেবার জন্য অনুরোধ করা হলো।
            </div>

            {/* Address Section */}
            <div
              style={{
                padding: '5px 9px',
                minHeight: '48px',
                fontSize: '8.6px',
                lineHeight: 1.38,
                color: '#111827'
              }}
            >
              <span style={{ fontWeight: 600 }}>ঠিকানা:</span> {data.nidAddressLine || '-'}
            </div>

            {/* Blood Group, Birth Place & Print Version */}
            <div
              style={{
                padding: '3px 9px',
                borderTop: '1px solid #d1d5db',
                borderBottom: '1px solid #374151',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                fontSize: '8.2px',
                color: '#111827'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span>
                  রক্তের গ্রুপ/Blood Group:{' '}
                  <strong style={{ color: '#dc2626' }}>{data.bloodGroup || ''}</strong>
                </span>
                <span>
                  জন্মস্থান: <strong>{data.birthPlace || '-'}</strong>
                </span>
              </div>
              <span
                style={{
                  backgroundColor: '#111827',
                  color: '#ffffff',
                  padding: '1px 5px',
                  fontSize: '7.5px',
                  fontWeight: 600,
                  flexShrink: 0
                }}
              >
                মূদ্রণ: ০১
              </span>
            </div>

            {/* Authority Signature & Issue Date */}
            <div
              style={{
                padding: '4px 9px 2px 9px',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                fontSize: '8.5px',
                color: '#111827'
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: 'cursive, serif',
                    fontSize: '12px',
                    color: '#374151',
                    lineHeight: 1,
                    marginBottom: '2px',
                    paddingLeft: '14px'
                  }}
                >
                  A.K.M.
                </div>
                <div style={{ fontWeight: 600 }}>প্রদানকারী কর্তৃপক্ষের স্বাক্ষর</div>
              </div>
              <div style={{ fontSize: '8.5px' }}>
                প্রদানের তারিখ: <span style={{ fontWeight: 600 }}>{issueDateBn}</span>
              </div>
            </div>

            {/* PDF417 Barcode */}
            <div
              style={{
                padding: '4px 9px 7px 9px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#ffffff'
              }}
            >
              <canvas
                ref={barcodeCanvasRef}
                style={{
                  width: '100%',
                  maxWidth: '316px',
                  height: '44px',
                  display: 'block'
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
