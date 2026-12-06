import PDFDocument from 'pdfkit';
import { getProgressSummary, getStuckStretches } from './progressService.js';
import { getPlannedVsActual } from './planService.js';

/**
 * Stretch Feature: Generate a weekly progress PDF buffer for a package.
 */
export async function generateWeeklyProgressPdfBuffer(packageId) {
  const [summary, stuck, planData] = await Promise.all([
    getProgressSummary({ packageId }),
    getStuckStretches({ packageId }),
    getPlannedVsActual(packageId),
  ]);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc
      .fontSize(18)
      .font('Helvetica-Bold')
      .text(`Weekly Layer-Wise Progress Report — ${summary.package.code}`, { align: 'left' });
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#475569')
      .text(
        `${summary.package.name} | Chainage: ${summary.package.startChainage} to ${summary.package.endChainage} (${summary.package.totalKm} km)`
      );
    doc.text(`Generated: ${new Date().toISOString().slice(0, 10)} | Overall Progress: ${summary.overallPercent}%`);
    doc.moveDown(1.2);

    // Layer Progress Table
    doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('1. Layer-Wise Progress (Approved RFIs Only)');
    doc.moveDown(0.5);

    const planByLayerId = new Map(planData.layerStatus.map((p) => [p.layerId, p]));

    const colX = [45, 165, 235, 305, 375, 445, 505];
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#334155');
    doc.text('Layer', colX[0], doc.y);
    const headerY = doc.y - 11;
    doc.text('Actual (km)', colX[1], headerY);
    doc.text('Planned (km)', colX[2], headerY);
    doc.text('Complete %', colX[3], headerY);
    doc.text('Days Behind', colX[4], headerY);
    doc.text('Open', colX[5], headerY);
    doc.text('At Risk', colX[6], headerY);
    doc.moveDown(0.4);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.4);

    doc.font('Helvetica').fillColor('#0f172a');
    for (const l of summary.layers) {
      const p = planByLayerId.get(l.layerId);
      const y = doc.y;
      doc.text(`${l.sequenceOrder}. ${l.name}`, colX[0], y);
      doc.text(l.kmDone.toFixed(3), colX[1], y);
      doc.text((p?.plannedToDateKm ?? 0).toFixed(3), colX[2], y);
      doc.text(`${l.percentComplete}%`, colX[3], y);
      doc.text(String(p?.daysBehind ?? 0), colX[4], y);
      doc.text(String(l.openCount), colX[5], y);
      doc.text(String(l.atRiskCount), colX[6], y);
      doc.moveDown(0.7);
    }

    doc.moveDown(1);
    doc.fontSize(13).font('Helvetica-Bold').text('2. Stuck Stretches (>30 Days Since Lower Layer Approval)');
    doc.moveDown(0.4);
    doc.fontSize(9).font('Helvetica');

    if (stuck.idleApprovedStretches.length === 0) {
      doc.fillColor('#64748b').text('No stretches idle for more than 30 days.');
    } else {
      for (const item of stuck.idleApprovedStretches.slice(0, 15)) {
        doc
          .fillColor('#0f172a')
          .text(
            `• ${item.approvedLayerName} -> ${item.nextLayerName}: ${item.rangeLabel} (${item.lengthKm} km) — ${item.daysSinceApproved} days idle (RFI ${item.rfiNumber})`
          );
      }
    }

    doc.moveDown(1);
    doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('3. Inspections Pending > 48 Hours');
    doc.moveDown(0.4);
    doc.fontSize(9).font('Helvetica');

    if (stuck.overdueInspections.length === 0) {
      doc.fillColor('#64748b').text('No RFIs waiting more than 48 hours for inspection.');
    } else {
      for (const item of stuck.overdueInspections.slice(0, 15)) {
        doc
          .fillColor('#0f172a')
          .text(
            `• ${item.rfiNumber} (${item.layerName}, ${item.rangeLabel}) — Status: ${item.status}, Waiting: ${item.hoursWaiting}h`
          );
      }
    }

    doc.end();
  });
}
