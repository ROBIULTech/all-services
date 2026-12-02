import React, { useEffect, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Download, Loader2, Printer } from 'lucide-react';
import { Order } from '../types';

export interface TinCertificateData {
  tin?: string;
  nameEn?: string;
  fatherName?: string;
  motherName?: string;
  presentAddress?: string;
  permanentAddress?: string;
  previousTIN?: string;
  taxZone?: string;
  taxCircle?: string;
  status?: string;
  date?: string;
  qr?: string;
  zoneAddress?: string;
  zonePhone?: string;
}

function normalizeQrDataUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Some APIs prefix JPEG base64 (/9j/...) with image/png; normalize for reliable canvas/PDF rendering
  if (trimmed.startsWith('data:image/png;base64,/9j/')) {
    return trimmed.replace('data:image/png;base64,', 'data:image/jpeg;base64,');
  }
  if (trimmed.startsWith('data:') || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (trimmed.startsWith('/9j/')) {
    return `data:image/jpeg;base64,${trimmed}`;
  }
  if (trimmed.startsWith('iVBORw0')) {
    return `data:image/png;base64,${trimmed}`;
  }
  return trimmed;
}

function normalizeTinPayload(raw: any): TinCertificateData | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    (raw.result && typeof raw.result === 'object' ? raw.result : null) ||
    (raw.data && typeof raw.data === 'object' ? raw.data : null) ||
    raw;

  if (!candidate || typeof candidate !== 'object') return null;

  const tinVal = candidate.TIN || candidate.tin || candidate.tinNumber || candidate.tin_no || raw.tin || '';
  const hasTinFields = Boolean(
    tinVal ||
      candidate.taxZone ||
      candidate.taxCircle ||
      candidate.zoneAddress ||
      candidate.previousTIN
  );
  if (!hasTinFields) return null;

  return {
    tin: String(tinVal || ''),
    nameEn: String(candidate.nameEn || candidate.name || candidate.taxpayerName || ''),
    fatherName: String(candidate.fatherName || candidate.father || ''),
    motherName: String(candidate.motherName || candidate.mother || ''),
    presentAddress: String(candidate.presentAddress || candidate.currentAddress || candidate.address || ''),
    permanentAddress: String(candidate.permanentAddress || candidate.presentAddress || candidate.address || ''),
    previousTIN: String(candidate.previousTIN || 'Not Applicable'),
    taxZone: String(candidate.taxZone || ''),
    taxCircle: String(candidate.taxCircle || ''),
    status: String(candidate.status || 'Individual'),
    date: String(candidate.date || candidate.issueDate || ''),
    qr: normalizeQrDataUrl(candidate.QR || candidate.qr || candidate.qrCode || candidate.qr_code || ''),
    zoneAddress: String(candidate.zoneAddress || ''),
    zonePhone: String(candidate.zonePhone || '')
  };
}

export function extractTinDataFromOrder(order?: Order | null): TinCertificateData | null {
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
        const normalized = normalizeTinPayload(parsed);
        if (normalized) return normalized;
      }
    } catch {
      // fallback to order.data
    }
  }

  // 2. Check order.data (may contain "TIN Number: ...\n\nAPI Result:\n{...}")
  if (order.data && typeof order.data === 'string') {
    const firstBrace = order.data.indexOf('{');
    const lastBrace = order.data.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const jsonSlice = order.data.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(jsonSlice);
        const normalized = normalizeTinPayload(parsed);
        if (normalized) return normalized;
      } catch {
        // ignore parse error
      }
    }
  }

  return null;
}

export async function downloadTinCertificatePdf(containerEl: HTMLElement, tin?: string): Promise<void> {
  if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
    try {
      await (document as any).fonts.ready;
    } catch {
      // ignore
    }
  }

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
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 12;
  const marginY = 12;
  let targetWidth = pageWidth - marginX * 2;
  let targetHeight = (canvas.height * targetWidth) / canvas.width;
  if (targetHeight > pageHeight - marginY * 2) {
    targetHeight = pageHeight - marginY * 2;
    targetWidth = (canvas.width * targetHeight) / canvas.height;
  }
  const offsetX = (pageWidth - targetWidth) / 2;

  pdf.addImage(imgData, 'PNG', offsetX, marginY, targetWidth, targetHeight);
  const safeTin = (tin || 'certificate').replace(/[^a-zA-Z0-9_-]/g, '');
  pdf.save(`tin-${safeTin}.pdf`);
}

interface TinCertificatePreviewProps {
  data: TinCertificateData;
  autoDownload?: boolean;
  onDownloadComplete?: () => void;
}

export const TinCertificatePreview: React.FC<TinCertificatePreviewProps> = ({
  data,
  autoDownload = false,
  onDownloadComplete
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const autoDownloadedRef = useRef(false);

  useEffect(() => {
    setQrFailed(false);
  }, [data.qr]);

  const handleDownloadPdf = async () => {
    if (!containerRef.current || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await downloadTinCertificatePdf(containerRef.current, data.tin);
      onDownloadComplete?.();
    } catch (err: any) {
      console.error('TIN PDF generation failed:', err);
      alert('TIN PDF ডাউনলোডে সমস্যা হয়েছে, অনুগ্রহ করে প্রিন্ট বাটন থেকে Save as PDF ব্যবহার করুন।');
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

  const formattedZone = data.taxZone
    ? /^taxes\s+zone/i.test(data.taxZone)
      ? data.taxZone
      : `Taxes Zone ${data.taxZone}`
    : '-';

  return (
    <div className="w-full flex flex-col items-center gap-4">
      <div className="no-print w-full flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="text-xs text-slate-600 font-medium">
          অফিশিয়াল ই-টিন (e-TIN) সার্টিফিকেট প্রিভিউ — <strong className="text-slate-900">TIN: {data.tin || 'N/A'}</strong>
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

      {/* Official NBR e-TIN Certificate Sheet (Strict Hex Colors for html2canvas compatibility) */}
      <div className="w-full overflow-x-auto pb-2 flex justify-center">
        <div
          id="tin-certificate-container"
          ref={containerRef}
          style={{
            backgroundColor: '#ffffff',
            width: '680px',
            minWidth: '680px',
            padding: '22px',
            boxSizing: 'border-box',
            fontFamily: "'Times New Roman', Times, Georgia, serif",
            color: '#111827'
          }}
        >
          <div
            style={{
              border: '2px solid #1e293b',
              padding: '4px',
              backgroundColor: '#ffffff'
            }}
          >
            <div
              style={{
                border: '1px solid #475569',
                padding: '28px 34px 24px 34px',
                position: 'relative',
                backgroundColor: '#ffffff',
                overflow: 'hidden'
              }}
            >
              {/* Subtle Official Crest Watermark */}
              <img
                src="/nid-assets/govt-seal.png"
                alt=""
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: '290px',
                  height: '290px',
                  objectFit: 'contain',
                  opacity: 0.07,
                  pointerEvents: 'none',
                  zIndex: 0
                }}
              />

              <div style={{ position: 'relative', zIndex: 1 }}>
                {/* Header */}
                <div style={{ textAlign: 'center', marginBottom: '20px' }}>
                  <img
                    src="/nid-assets/govt-seal.png"
                    alt="Government of Bangladesh"
                    style={{
                      width: '62px',
                      height: '62px',
                      objectFit: 'contain',
                      display: 'block',
                      margin: '0 auto 8px auto'
                    }}
                  />
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                    Government of the People&apos;s Republic of Bangladesh
                  </div>
                  <div style={{ fontSize: '15.5px', fontWeight: 700, color: '#1e293b', marginTop: '2px' }}>
                    National Board of Revenue
                  </div>
                  <div
                    style={{
                      fontSize: '15.5px',
                      fontWeight: 700,
                      color: '#0f172a',
                      marginTop: '10px',
                      textDecoration: 'underline'
                    }}
                  >
                    Taxpayer&apos;s Identification Number (TIN) Certificate
                  </div>
                  <div
                    style={{
                      fontSize: '17px',
                      fontWeight: 700,
                      color: '#0f172a',
                      marginTop: '8px',
                      letterSpacing: '0.5px'
                    }}
                  >
                    TIN : {data.tin || '-'}
                  </div>
                </div>

                {/* Certification Intro Paragraph */}
                <p
                  style={{
                    fontSize: '13.5px',
                    lineHeight: 1.65,
                    color: '#111827',
                    marginBottom: '18px',
                    textAlign: 'justify'
                  }}
                >
                  This is to Certify that{' '}
                  <strong style={{ color: '#0f172a' }}>{data.nameEn || '-'}</strong> is a Registered Taxpayer of National Board of Revenue under the jurisdiction of{' '}
                  <strong style={{ color: '#0f172a' }}>{data.taxCircle || '-'}</strong>,{' '}
                  <strong style={{ color: '#0f172a' }}>{formattedZone}</strong>.
                </p>

                {/* Taxpayer Particulars */}
                <div style={{ marginBottom: '18px' }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      textDecoration: 'underline',
                      marginBottom: '10px',
                      color: '#0f172a'
                    }}
                  >
                    Taxpayer&apos;s Particulars :
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.2px', lineHeight: 1.55 }}>
                    <tbody>
                      <tr>
                        <td style={{ width: '175px', padding: '3px 6px 3px 0', verticalAlign: 'top' }}>1) Name</td>
                        <td style={{ width: '14px', padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', fontWeight: 700, verticalAlign: 'top' }}>{data.nameEn || '-'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>2) Father&apos;s Name</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.fatherName || '-'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>3) Mother&apos;s Name</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.motherName || '-'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>4.a) Current Address</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.presentAddress || '-'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>4.b) Permanent Address</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.permanentAddress || '-'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>5) Previous TIN</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.previousTIN || 'Not Applicable'}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 6px 3px 0', verticalAlign: 'top' }}>6) Status</td>
                        <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '3px 0', verticalAlign: 'top' }}>{data.status || 'Individual'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Issue Date */}
                <div style={{ fontSize: '13.2px', marginBottom: '18px', color: '#111827' }}>
                  <strong>Date :</strong> {data.date || '-'}
                </div>

                {/* Please Note */}
                <div style={{ fontSize: '12px', lineHeight: 1.55, color: '#1f2937', marginBottom: '26px' }}>
                  <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '4px' }}>
                    Please Note:
                  </div>
                  <div style={{ paddingLeft: '14px' }}>
                    <div>1. A Taxpayer is liable to file the Return of Income under section 166 of the Income Tax Act, 2023.</div>
                    <div>2. Failure to file Return of Income under Section 166 is liable to-</div>
                    <div style={{ paddingLeft: '18px' }}>
                      <div>(a) Penalty under section 266; and</div>
                      <div>(b) Prosecution under section 311 of the Income Tax Act, 2023.</div>
                    </div>
                  </div>
                </div>

                {/* QR + Authority Block */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: '20px',
                    marginTop: '12px'
                  }}
                >
                  <div style={{ width: '118px', minHeight: '118px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {data.qr && !qrFailed ? (
                      <img
                        src={data.qr}
                        alt="TIN Verification QR"
                        crossOrigin="anonymous"
                        onError={() => setQrFailed(true)}
                        style={{
                          width: '112px',
                          height: '112px',
                          objectFit: 'contain',
                          border: '1px solid #cbd5e1',
                          padding: '3px',
                          backgroundColor: '#ffffff'
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '110px',
                          height: '110px',
                          border: '1px dashed #94a3b8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '11px',
                          color: '#64748b',
                          textAlign: 'center'
                        }}
                      >
                        e-TIN Verified
                      </div>
                    )}
                  </div>

                  <div style={{ fontSize: '12.5px', lineHeight: 1.5, textAlign: 'left', maxWidth: '300px', color: '#111827' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.2px', color: '#0f172a' }}>
                      Deputy Commissioner of Taxes
                    </div>
                    {data.taxCircle && <div>{data.taxCircle}</div>}
                    {data.taxZone && <div>{formattedZone}</div>}
                    {data.zoneAddress && <div>Address : {data.zoneAddress}</div>}
                    {data.zonePhone && <div>Phone : {data.zonePhone}</div>}
                  </div>
                </div>

                {/* Footer NB */}
                <div
                  style={{
                    marginTop: '22px',
                    paddingTop: '10px',
                    borderTop: '1px solid #cbd5e1',
                    textAlign: 'center',
                    fontSize: '11px',
                    color: '#475569',
                    fontStyle: 'italic'
                  }}
                >
                  N. B: This is a system generated certificate and requires no manual signature.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
