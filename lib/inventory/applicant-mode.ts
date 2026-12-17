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
