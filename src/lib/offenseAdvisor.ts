import type { AnalysisResult, OffenseAssessment, OffenseItem, OffenseSeverity } from '../types';

export function buildLocalOffenseAssessment(analysis: AnalysisResult): OffenseAssessment {
  const { motorcycles, summary, quality } = analysis;

  if (motorcycles.length === 0) {
    return {
      overallStatus: 'No Motorcycle Detected',
      primaryOffense: 'No Two-Wheeler Traffic Detected',
      severity: 'Compliant',
      sceneSummary: `No motorcycles or two-wheelers met the detection confidence threshold in "${analysis.sourceName}".`,
      offenses: [],
      generalSuggestions: [
        'Verify the uploaded photo clearly frames the motorcycle, rider head region, and rear license plate.',
        'If riders appear small or distant, upload a closer road-camera crop or adjust the motorcycle confidence threshold in System Settings.',
        'Ensure adequate lighting and minimal motion blur for optimal helmet and ANPR recognition.',
      ],
      verificationSource: 'Local Computer Vision',
    };
  }

  const offenses: OffenseItem[] = [];

  for (const moto of motorcycles) {
    const noHelmetCount = moto.riders.filter((r) => r.helmetStatus === 'no_helmet').length;
    const uncertainCount = moto.riders.filter((r) => r.helmetStatus === 'uncertain').length;
    const minimalGearCount = moto.riders.filter((r) => r.safetyGearStatus === 'minimal').length;

    if (noHelmetCount > 0 && moto.isTripleRiding) {
      offenses.push({
        offenseType: 'Combined Offense: Riding Without Helmet & Triple Riding',
        severity: 'Critical',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} shows ${moto.riderCount} riders on a single two-wheeler with ${noHelmetCount} rider(s) lacking a protective helmet (${moto.overallConfidence}% confidence).`,
        suggestions: [
          'Wear an ISI/DOT/ECE-certified full-face helmet with the chin strap fastened for every occupant before riding.',
          'Restrict two-wheeler occupancy strictly to a maximum of 2 persons (rider and one pillion passenger) to maintain braking balance and steering control.',
          'Issue combined e-challan citations for both riding without protective headgear and overloading (triple riding), and log this frame for patrol follow-up.',
          'Direct offenders toward mandatory road-safety awareness counseling before vehicle release.',
        ],
      });
    } else if (noHelmetCount > 0) {
      offenses.push({
        offenseType: 'Riding Without Protective Helmet',
        severity: 'High',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} detected ${noHelmetCount} rider(s) without a helmet out of ${moto.riderCount} occupant(s) (${moto.overallConfidence}% confidence).`,
        suggestions: [
          'Always wear a certified full-face or open-face protective helmet with a locked chin strap to reduce traumatic head-injury risk.',
          'Ensure both the primary rider and pillion passenger wear properly fitted helmets on every trip.',
          'Record and verify this violation evidence to generate a statutory helmet-offense citation for the registered vehicle.',
          minimalGearCount > 0
            ? 'Adopt abrasion-resistant riding jacket, gloves, and closed footwear in addition to a helmet for full protective gear coverage.'
            : 'Conduct routine intersection enforcement checks during peak commuter hours.',
        ],
      });
    } else if (moto.isTripleRiding) {
      offenses.push({
        offenseType: 'Triple Riding (Overloading Two-Wheeler)',
        severity: 'High',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} detected ${moto.riderCount} persons riding on one motorcycle, exceeding the legal two-person limit (${moto.overallConfidence}% confidence).`,
        suggestions: [
          'Limit occupancy to 1 rider and at most 1 pillion passenger; use public transit or a four-wheeler when transporting 3 or more people.',
          'Avoid seating passengers on the fuel tank or rear edge, which impairs steering stability and increases stopping distance.',
          'Verify vehicle frame evidence and issue a triple-riding traffic citation alongside passenger safety warnings.',
        ],
      });
    } else if (moto.violationCategory === 'Safety Equipment Missing' || minimalGearCount > 0) {
      offenses.push({
        offenseType: 'Riding Without Proper Safety Equipment',
        severity: 'Moderate',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} shows rider(s) wearing minimal protective clothing/gear despite helmet checks (${moto.overallConfidence}% confidence).`,
        suggestions: [
          'Wear full sleeves, riding gloves, and sturdy closed-toe shoes or riding boots to prevent road rash and extremity injuries.',
          'Use high-visibility reflective strips or vests during dusk, dawn, and night travel.',
          'Inspect motorcycle mirrors, headlamp, and brake lights before entering multi-lane traffic.',
        ],
      });
    } else if (moto.isUncertain || uncertainCount > 0) {
      offenses.push({
        offenseType: 'Uncertain Helmet Visibility — Manual Review Required',
        severity: 'Review Required',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} could not be classified conclusively (${quality.qualityLabel}; ${moto.uncertaintyNotes.join(' ') || 'head region occluded or low contrast'}).`,
        suggestions: [
          'Have an officer manually inspect the cropped head region before issuing or rejecting any violation notice.',
          'Avoid automated citations when frame illumination is dark or motion-blurred to prevent false accusations.',
          'Reposition or clean overhead traffic camera optics and adjust shutter speed for clearer rider captures.',
        ],
      });
    } else {
      offenses.push({
        offenseType: 'Compliant — No Traffic Offense Detected',
        severity: 'Compliant',
        vehicleRef: moto.id,
        plateNumber: moto.plateNumber,
        description: `${moto.id} detected ${moto.riderCount} compliant rider(s) properly wearing protective helmets (${moto.overallConfidence}% confidence).`,
        suggestions: [
          'No enforcement action required; rider(s) demonstrate full helmet and occupancy compliance.',
          'Ensure helmet chin straps remain securely buckled and reflective gear is used in low-light hours.',
          'Maintain safe following distance and obey intersection speed limits.',
        ],
      });
    }
  }

  const hasCritical = offenses.some((o) => o.severity === 'Critical');
  const hasHigh = offenses.some((o) => o.severity === 'High');
  const hasModerate = offenses.some((o) => o.severity === 'Moderate');
  const hasReview = offenses.some((o) => o.severity === 'Review Required');

  let overallStatus: OffenseAssessment['overallStatus'] = 'Compliant';
  let severity: OffenseSeverity = 'Compliant';
  if (hasCritical || hasHigh || hasModerate) {
    overallStatus = 'Violation Detected';
    severity = hasCritical ? 'Critical' : hasHigh ? 'High' : 'Moderate';
  } else if (hasReview) {
    overallStatus = 'Review Required';
    severity = 'Review Required';
  }

  const primaryItem =
    offenses.find((o) => o.severity === 'Critical') ||
    offenses.find((o) => o.severity === 'High') ||
    offenses.find((o) => o.severity === 'Moderate') ||
    offenses.find((o) => o.severity === 'Review Required') ||
    offenses[0];

  const generalSuggestions = Array.from(
    new Set(offenses.flatMap((o) => o.suggestions))
  ).slice(0, 5);

  const sceneSummary = `Detected ${summary.motorcyclesCount} motorcycle(s) and ${summary.ridersCount} rider(s): ${summary.helmetViolationsCount} no-helmet violation(s), ${summary.tripleRidingCount} triple-riding offense(s), ${summary.compliantCount} compliant rider(s), and ${summary.uncertainCount} uncertain check(s).`;

  return {
    overallStatus,
    primaryOffense: primaryItem ? primaryItem.offenseType : 'Compliant — No Traffic Offense Detected',
    severity,
    sceneSummary,
    offenses,
    generalSuggestions,
    verificationSource: 'Local Computer Vision',
  };
}
