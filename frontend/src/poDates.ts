import type { CreatePOInput } from './types/po'

export function editableDates(form: CreatePOInput) {
  return {
    oaExpectedDate: form.oaExpectedDate ?? '',
    vendorEsd: form.vendorEsd ?? '',
    vendorEta: form.vendorEta ?? '',
    nextFollowUpDate: form.nextFollowUpDate ?? '',
  }
}
