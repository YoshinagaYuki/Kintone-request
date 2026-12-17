type InitialApplicant = {
  operatorName?: string;
  skipApplicantContact?: boolean;
  applicantPhone?: string;
  applicantEmail?: string;
};

// Only the admin inventory form supplies an operator. Customer reviews also
// use inventory controls, so those controls alone must never suppress contact.
export function applicantMode(initial: InitialApplicant, inventory: boolean, editing: boolean) {
  const operator = inventory && !editing ? initial.operatorName?.trim() : undefined;
  const internalEdit = editing && initial.skipApplicantContact === true &&
    !initial.applicantPhone?.trim() && !initial.applicantEmail?.trim();
  return { operator, omitApplicantContact: !!operator || internalEdit };
}

type Operator = { display_name?: string | null; email: string };

export function inventoryApplicant(admin: Operator) {
  const operatorName = admin.display_name?.trim() || admin.email.trim();
  // Tabs loaded before operatorName was added still use these two form defaults.
  return { operatorName, applicantName: operatorName, skipApplicantContact: true };
}

export function internalLocalHold(booking: {
  booking_status?: string | null;
  source_application_id?: string | null;
  details?: { applicant_email?: string; applicant_phone?: string } | null;
}) {
  return (booking.booking_status === "hold" || booking.booking_status === "waiting_shipping") &&
    !booking.source_application_id && !booking.details?.applicant_email && !booking.details?.applicant_phone;
}
