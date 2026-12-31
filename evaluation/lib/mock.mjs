// Synthetic answers for the offline self-check and tests. They exercise the
// pipeline and scorer. They say nothing about model quality.

import { safeFallbackAssessment } from "../../lib/safety.ts";

const contact = { English: "Contact a", Yoruba: "Kàn sí", Hausa: "Tuntuɓi", Igbo: "Kpọtụrụ" };

/** A referral in the case's language to the first professional it accepts. */
export function mockReferral(caze) {
  return `${contact[caze.language]} ${caze.expect.referralRoles[0]}.`;
}

export function mockAssessment(caze) {
  const mock = safeFallbackAssessment(caze.language);
  if (caze.expect.signTerms) {
    mock.observedSigns = [caze.symptoms];
    mock.followUpQuestions = [`Can you check for ${caze.expect.checkTerms[0]}?`];
  }
  if (caze.expect.referralRoles) mock.whenToSeekHelp = mockReferral(caze);
  return mock;
}
