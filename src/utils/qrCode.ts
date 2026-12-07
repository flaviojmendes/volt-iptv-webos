import QRCode from 'qrcode';

/**
 * Generates an ISO-18004 scannable QR code boolean matrix for any companion pairing URL.
 * Works across all iPhone/Android native camera QR scanners.
 */
export function buildQrMatrix(payload: string): boolean[][] {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const grid: boolean[][] = [];

  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(data[r * size + c]));
    }
    grid.push(row);
  }

  return grid;
}
