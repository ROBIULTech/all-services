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
    scale: 4,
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

const BangladeshGovtSealSvg: React.FC<{ size?: number }> = ({ size = 36 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 100 100"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <circle cx="50" cy="50" r="47" fill="#ffffff" stroke="#15803d" strokeWidth="2.5" />
    <circle cx="50" cy="50" r="42" fill="#ffffff" stroke="#15803d" strokeWidth="1" />
    <circle
      cx="50"
      cy="50"
      r="35"
      fill="none"
      stroke="#15803d"
      strokeWidth="3.2"
      strokeDasharray="2.2 2.4"
      opacity="0.72"
    />
    <circle cx="15" cy="54" r="2.2" fill="#15803d" />
    <circle cx="85" cy="54" r="2.2" fill="#15803d" />
    <circle cx="50" cy="50" r="25" fill="#dc2626" stroke="#eab308" strokeWidth="1.8" />
    <path
      d="M47 31 L52.5 32 L54.5 37.5 L59.5 40.5 L57.5 47 L60.5 53.5 L56.5 60.5 L53.5 68 L49 67 L46.5 58.5 L41.5 56 L39.5 48 L43 41.5 L41.5 35.5 Z"
      fill="#facc15"
    />
  </svg>
);

const ShaplaWatermarkSvg: React.FC<{ opacity?: number; size?: number }> = ({
  opacity = 0.42,
  size = 138
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 140 140"
    fill="none"
    style={{ opacity, display: 'block', flexShrink: 0 }}
  >
    {/* Outer circular golden-green ring */}
    <circle cx="70" cy="70" r="65" fill="#fefce8" fillOpacity="0.45" stroke="#c9be60" strokeWidth="2.2" />
    <circle cx="70" cy="70" r="59" stroke="#d4cb79" strokeWidth="1" />

    {/* Four 5-pointed stars (2 left, 2 right near top) */}
    <polygon points="44,24 45.8,28.5 50.6,28.8 46.8,31.8 48,36.5 44,33.8 40,36.5 41.2,31.8 37.4,28.8 42.2,28.5" fill="#c9be60" />
    <polygon points="33,35 34.5,38.8 38.6,39.1 35.4,41.6 36.4,45.6 33,43.3 29.6,45.6 30.6,41.6 27.4,39.1 31.5,38.8" fill="#c9be60" />
    <polygon points="96,24 97.8,28.5 102.6,28.8 98.8,31.8 100,36.5 96,33.8 92,36.5 93.2,31.8 89.4,28.8 94.2,28.5" fill="#c9be60" />
    <polygon points="107,35 108.5,38.8 112.6,39.1 109.4,41.6 110.4,45.6 107,43.3 103.6,45.6 104.6,41.6 101.4,39.1 105.5,38.8" fill="#c9be60" />

    {/* Top 3-leaf jute/tea crown */}
    <path d="M70 15 C66 23, 66 32, 70 39 C74 32, 74 23, 70 15 Z" fill="#b8ba5c" />
    <path d="M70 39 C62 34, 56 26, 56 20 C62 23, 67 30, 70 39 Z" fill="#c9be60" />
    <path d="M70 39 C78 34, 84 26, 84 20 C78 23, 73 30, 70 39 Z" fill="#c9be60" />

    {/* Left & Right Curved Rice Sheaves */}
    <path
      d="M50 108 C30 98, 22 72, 29 48 C34 56, 36 72, 42 86 C36 70, 34 55, 36 44"
      stroke="#b8ba5c"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M90 108 C110 98, 118 72, 111 48 C106 56, 104 72, 98 86 C104 70, 106 55, 104 44"
      stroke="#b8ba5c"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    {/* Rice grain ticks along sheaves */}
    <g fill="#c9be60">
      <ellipse cx="26" cy="64" rx="4" ry="2" transform="rotate(-25 26 64)" />
      <ellipse cx="26" cy="75" rx="4" ry="2" transform="rotate(-15 26 75)" />
      <ellipse cx="29" cy="86" rx="4" ry="2" transform="rotate(-5 29 86)" />
      <ellipse cx="36" cy="96" rx="4" ry="2" transform="rotate(15 36 96)" />
      <ellipse cx="114" cy="64" rx="4" ry="2" transform="rotate(25 114 64)" />
      <ellipse cx="114" cy="75" rx="4" ry="2" transform="rotate(15 114 75)" />
      <ellipse cx="111" cy="86" rx="4" ry="2" transform="rotate(5 111 86)" />
      <ellipse cx="104" cy="96" rx="4" ry="2" transform="rotate(-15 104 96)" />
    </g>

    {/* Center Shapla (Water Lily) */}
    <path d="M70 43 C63 57, 63 75, 70 86 C77 75, 77 57, 70 43 Z" fill="#c4bc54" />
    <path d="M68 85 C56 76, 51 60, 56 49 C62 56, 66 71, 68 85 Z" fill="#d4cb79" />
    <path d="M72 85 C84 76, 89 60, 84 49 C78 56, 74 71, 72 85 Z" fill="#d4cb79" />
    <path d="M66 86 C50 82, 42 70, 44 60 C52 65, 60 75, 66 86 Z" fill="#ded68c" />
    <path d="M74 86 C90 82, 98 70, 96 60 C88 65, 80 75, 74 86 Z" fill="#ded68c" />

    {/* Water waves below Shapla */}
    <path d="M42 93 Q51 89 60 93 T78 93 T98 93" stroke="#b8ba5c" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M46 100 Q54 96 62 100 T78 100 T94 100" stroke="#b8ba5c" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M51 107 Q58 103 65 107 T79 107 T89 107" stroke="#b8ba5c" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M58 114 Q64 111 70 114 T82 114" stroke="#b8ba5c" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const AuthoritySignatureSvg: React.FC = () => (
  <svg
    width="52"
    height="24"
    viewBox="0 0 90 42"
    fill="none"
    style={{ display: 'block', marginLeft: '44px', marginBottom: '1px' }}
  >
    <path
      d="M28 36 L34 20 L35 33 L40 19 L41 31 L46 16 L47 28 L52 14 L53 25 C58 14, 67 4, 71 4 C74 4, 64 12, 46 16"
      stroke="#111827"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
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
        height: 6,
        columns: 12,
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
            alignItems: 'stretch',
            justifyContent: 'center',
            gap: '10px',
            width: '710px',
            minWidth: '710px',
            boxSizing: 'border-box',
            fontFamily: "'Noto Sans Bengali', 'Hind Siliguri', 'SolaimanLipi', Arial, sans-serif",
            color: '#000000'
          }}
        >
          {/* FRONT SIDE CARD */}
          <div
            style={{
              width: '334px',
              height: '210px',
              border: '1.5px solid #000000',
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
                gap: '6px',
                padding: '5px 8px 4px 8px',
                borderBottom: '1.5px solid #000000',
                backgroundColor: '#ffffff'
              }}
            >
              <BangladeshGovtSealSvg size={36} />
              <div style={{ flex: 1, textAlign: 'center', lineHeight: 1.18 }}>
                <div style={{ fontSize: '13.5px', fontWeight: 400, color: '#000000' }}>
                  গণপ্রজাতন্ত্রী বাংলাদেশ সরকার
                </div>
                <div style={{ fontSize: '8.7px', fontWeight: 400, color: '#007a00', marginTop: '1px' }}>
                  Government of the People&apos;s Republic of Bangladesh
                </div>
                <div style={{ fontSize: '8.8px', fontWeight: 400, marginTop: '1px' }}>
                  <span style={{ color: '#e60000' }}>National ID Card</span>
                  <span style={{ color: '#000000' }}> / জাতীয় পরিচয় পত্র</span>
                </div>
              </div>
            </div>

            {/* Front Body */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                padding: '6px 9px',
                gap: '9px',
                position: 'relative',
                backgroundColor: '#ffffff'
              }}
            >
              {/* Authentic Shapla National Emblem Watermark */}
              <div
                style={{
                  position: 'absolute',
                  left: '114px',
                  top: '5px',
                  pointerEvents: 'none',
                  zIndex: 0
                }}
              >
                <ShaplaWatermarkSvg opacity={0.44} size={138} />
              </div>

              {/* Photo & Signature Column */}
              <div
                style={{
                  width: '68px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                  flexShrink: 0,
                  zIndex: 1
                }}
              >
                <div
                  style={{
                    width: '66px',
                    height: '82px',
                    backgroundColor: 'transparent',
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
                    width: '66px',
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
                  justifyContent: 'flex-start',
                  paddingTop: '2px',
                  gap: '4.5px',
                  fontSize: '9.8px',
                  lineHeight: 1.28,
                  zIndex: 1
                }}
              >
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '42px', flexShrink: 0, color: '#000000', fontSize: '9.8px' }}>নাম:</span>
                  <span style={{ fontWeight: 700, fontSize: '12.5px', color: '#000000' }}>{data.name || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '42px', flexShrink: 0, color: '#000000', fontSize: '9.3px' }}>Name:</span>
                  <span style={{ fontWeight: 400, fontSize: '10.8px', color: '#000000', fontFamily: 'Arial, sans-serif' }}>
                    {data.nameEn || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '42px', flexShrink: 0, color: '#000000', fontSize: '9.5px' }}>পিতা:</span>
                  <span style={{ color: '#000000', fontSize: '9.8px' }}>{data.father || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ width: '42px', flexShrink: 0, color: '#000000', fontSize: '9.5px' }}>মাতা:</span>
                  <span style={{ color: '#000000', fontSize: '9.8px' }}>{data.mother || '-'}</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline', marginTop: '1px' }}>
                  <span style={{ color: '#000000', fontSize: '9.3px', fontFamily: 'Arial, sans-serif' }}>Date of Birth:</span>
                  <span style={{ fontWeight: 400, color: '#e60000', fontSize: '9.6px', fontFamily: 'Arial, sans-serif' }}>
                    {formattedDob || '-'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline' }}>
                  <span style={{ color: '#000000', fontSize: '9.3px', fontFamily: 'Arial, sans-serif' }}>ID NO:</span>
                  <span style={{ fontWeight: 700, color: '#e60000', fontSize: '10.6px', fontFamily: 'Arial, sans-serif', letterSpacing: '0.2px' }}>
                    {data.nationalId || '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BACK SIDE CARD */}
          <div
            style={{
              width: '334px',
              height: '210px',
              border: '1.5px solid #000000',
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
                padding: '5px 8px',
                borderBottom: '1.5px solid #000000',
                fontSize: '8.2px',
                lineHeight: 1.32,
                color: '#000000'
              }}
            >
              এই কার্ডটি গণপ্রজাতন্ত্রী বাংলাদেশ সরকারের সম্পত্তি। কার্ডটি ব্যবহারকারী ব্যতীত অন্য কোথাও পাওয়া গেলে নিকটস্থ পোস্ট অফিসে জমা দেবার জন্য অনুরোধ করা হলো।
            </div>

            {/* Address Section */}
            <div
              style={{
                padding: '4px 8px',
                flex: 1,
                fontSize: '8.4px',
                lineHeight: 1.35,
                color: '#000000',
                overflow: 'hidden'
              }}
            >
              <span>ঠিকানা:</span> {data.nidAddressLine || '-'}
            </div>

            {/* Blood Group, Birth Place & Print Version (No top line, crisp bottom line matching original NID) */}
            <div
              style={{
                padding: '0 0 0 8px',
                borderBottom: '1.5px solid #000000',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                gap: '6px',
                fontSize: '8px',
                color: '#000000'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '2px', flexWrap: 'wrap' }}>
                <span>
                  রক্তের গ্রুপ/Blood Group:{' '}
                  <strong style={{ color: '#dc2626' }}>{data.bloodGroup || ''}</strong>
                </span>
                <span>
                  জন্মস্থান: <span>{data.birthPlace || '-'}</span>
                </span>
              </div>
              <div
                style={{
                  backgroundColor: '#000000',
                  color: '#ffffff',
                  padding: '2px 5px 3px 5px',
                  fontSize: '7.6px',
                  fontWeight: 500,
                  lineHeight: 1.1,
                  flexShrink: 0
                }}
              >
                মূদ্রণ: ০১
              </div>
            </div>

            {/* Authority Signature & Issue Date */}
            <div
              style={{
                padding: '2px 8px 2px 8px',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                fontSize: '8.8px',
                color: '#000000'
              }}
            >
              <div>
                <AuthoritySignatureSvg />
                <div style={{ fontWeight: 400 }}>প্রদানকারী কর্তৃপক্ষের স্বাক্ষর</div>
              </div>
              <div style={{ fontSize: '8.6px', paddingBottom: '1px' }}>
                প্রদানের তারিখ: <span>{issueDateBn}</span>
              </div>
            </div>

            {/* PDF417 Barcode */}
            <div
              style={{
                padding: '3px 8px 6px 8px',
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
                  maxWidth: '314px',
                  height: '33px',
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
