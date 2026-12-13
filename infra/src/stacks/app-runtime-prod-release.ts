/**
 * The live web runtime's release settings, committed so a `cdk deploy` of
 * AarvasaAppRuntimeProd reproduces what production runs instead of silently
 * dropping it. Only non-identifying values live here; the account ID and the
 * exact signer-secret ARN still arrive as -c context (bin/aarvasa-app-runtime-prod.ts),
 * and synthesis fails if the release needs them and they are missing.
 *
 * Production (ECS task AarvasaAppRuntimeProdTaskAB11796B:25, 2026-12-06):
 * the REEF experience is on and the residence is served signed from the models
 * CDN (distribution EE0GUTR08FXT2, key group with public key K3SVKCONPL5545).
 * Refresh-token rotation stays off until its migration and the mobile client
 * transition ship (enable it with -c aarvasa:mobileRefreshRotationEnabled=1 and
 * its legacy window, never here by default).
 *
 * To withdraw REEF deliberately, change this file in a reviewed commit, or pass
 * -c aarvasa:reefRelease=withdraw for a one-off synth.
 */
export const APP_RUNTIME_PROD_RELEASE = {
  reefExperienceEnabled: true,
  signer: {
    /** Name of the Secrets Manager secret holding the private key (the exact ARN is passed as context). */
    secretName: "aarvasa/prod/cloudfront/model-signer",
    publicKeyId: "K3SVKCONPL5545",
    mediaOrigin: "https://doddmim7wttd0.cloudfront.net/",
  },
  reefResidenceOrigin: "https://doddmim7wttd0.cloudfront.net/m/reefresidence/75a70e8e5507018f",
} as const;
