import { axiomToJSON, type FormAnswers, type FormField, type Schema } from "onto-ts";
import type { Label, NumericField } from "./fields.js";

export const JP_TAX_PREFIX = "https://github.com/takeshy/jp-tax-okf#";

/** Only the direct period constraints of the Japanese bundle are used for presentation. */
export function outsideTaxPeriod(schema: Schema, concept: string, { values }: { values: FormAnswers }): boolean {
  if (schema.prefix !== JP_TAX_PREFIX) return false;
  return schema.conceptMeta(concept).axioms.some(a => {
    const rule = axiomToJSON(a);
    if (typeof rule === "string") return false;
    if (rule.op === "hasValue" && rule.property === "tax_year" && typeof values.tax_year === "number")
      return typeof rule.value === "number" && rule.value !== values.tax_year;
    const date = values.acquired_on;
    if (rule.op !== "dataSome" || rule.property !== "acquired_on" || typeof date !== "string") return false;
    const { gte, lte } = rule.range;
    return (typeof gte === "string" && date < gte) || (typeof lte === "string" && date > lte);
  });
}

export function percentToBasisPoints(value: string): number | undefined {
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(value) || Number(value) > 100) return undefined;
  return Math.round(Number(value) * 100);
}

function shareField(schema: Schema) {
  return schema.prefix === JP_TAX_PREFIX && schema.properties.get("business_share_bp")?.type === "integer";
}

export function numericField(schema: Schema, field: FormField, label: Label): NumericField | undefined {
  if (!shareField(schema) || field.group || field.property !== "business_share_bp") return;
  return {
    label: label("Business use (%)", "業務に必要な割合（%）"), min: 0, max: 100, step: 0.01, placeholder: "50",
    display: value => String(value / 100), parse: percentToBasisPoints,
    error: label("Enter 0–100 with up to two decimal places.", "0～100 の範囲で小数第2位まで入力してください。"),
  };
}

// Sessions and tests use basis points even though the interactive control displays percent.
export function validateAnswers(schema: Schema, answers: FormAnswers, lang: string) {
  const bp = answers.business_share_bp;
  if (bp == null || !shareField(schema)) return;
  if (typeof bp !== "number" || !Number.isSafeInteger(bp) || bp < 0 || bp > 10000) {
    throw new TypeError(lang.startsWith("ja") ? "業務に必要な割合は0～100%の範囲で指定してください。" :
      "Business use must be between 0% and 100%.");
  }
}
