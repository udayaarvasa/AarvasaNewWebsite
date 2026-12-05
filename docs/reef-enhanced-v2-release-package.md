# REEF enhanced-v2 release package

Status: prepared locally only. No object has been uploaded, no CDN distribution
has been changed, and public AR remains gated.

## Release identity

| Item | Value |
| --- | --- |
| Website enhanced-v2 asset baseline | `75a70e8e5507018f11e4b6c736068000989e8123` |
| Website closure commit | `092d0a2983538bd81d6d09087f9c98423ec8eb9d` |
| Mobile commit after closure | `575b7e7f60bf297b0456c6da57a177c71ef66088` |
| Feature flags | Website `AARVASA_REEF_EXPERIENCE=1`; mobile `VITE_REEF_EXPERIENCE=1` |
| Residence profile | `enhanced` / `reef-enhanced-residence-v2` |
| Residence label | Illustrative show residence — not a real REEF unit |

## Exact CDN object plan

Use the existing Aarvasa media CDN and its published-object contract. The
origin hostname is intentionally not filled in until the owner approves the
existing distribution. The immutable suffixes are exact:

```text
m/reefresidence/75a70e8e5507018f/residence.json
m/reefresidence/75a70e8e5507018f/residence-full.glb
m/reefresidence/75a70e8e5507018f/residence-lite.glb
```

The website and app should set `AARVASA_REEF_RESIDENCE_ORIGIN` / the bundled
residence base to the approved CDN origin plus the version directory. Do not
use query-string versioning. The existing edge contract requires `m/{mediaId}/{contentHash}/{file}`.

| Object | Bytes | SHA-256 | Content-Type | Cache-Control |
| --- | ---: | --- | --- | --- |
| `residence.json` | 14,174 | `49f2c807006108e3dac3226a8de249d277705b7c26db4eaa2e56e3d4131611a2` | `application/json` | `public, max-age=300` |
| `residence-full.glb` | 9,018,652 | `2b555e473a4dd439c3948b6133e51fb552cb0c78aa53ee240f79d4d4d4c7f4ac` | `model/gltf-binary` | `public, max-age=31536000, immutable` |
| `residence-lite.glb` | 4,934,544 | `4ed4effbddb9dcabedf4fbb1178fc94e8c7466f4e9ab05425f88bcda0127f007` | `model/gltf-binary` | `public, max-age=31536000, immutable` |

Total stored bytes: 13,967,370 (13.32 MiB / 0.01397 decimal GB), before S3
metadata and version retention.

## Cost estimate

This is an estimate, not a billing quote. The existing CloudFront account-level
allowance includes 1 TB data transfer out and 10 million HTTP/HTTPS requests
per month; confirm the account’s current tier before release. S3 request and
storage rates are region-specific.

| Scenario | Data delivered | Example transfer at $0.085/GB* |
| --- | ---: | ---: |
| 1,000 lite loads | 4.60 GiB | $0.39 |
| 1,000 full loads | 8.40 GiB | $0.71 |
| 100 full + 900 lite loads | 4.98 GiB | $0.42 |

\* Illustrative first-tier CloudFront rate only; the account free allowance,
viewer region, negotiated pricing and any flat-rate plan can reduce or change
this. Storage for one 13.32 MiB copy is sub-cent per month at ordinary S3
Standard rates; retaining the previous version doubles only this tiny object
footprint. The three GETs per first load are within the normal request allowance.

References: [CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/),
[CloudFront FAQ](https://aws.amazon.com/cloudfront/faqs/), and
[S3 pricing](https://aws.amazon.com/s3/pricing/).

## Upload and rollback procedure

1. Validate the three local files against the hashes above and validate the
   published key against `shared/media-contract.ts`.
2. Upload to the existing approved published-media path with the content types
   and cache headers above. Do not overwrite an existing key.
3. Verify `GET` and `HEAD`, CORS from the approved website and
   `capacitor://localhost`, and a range request for both GLBs.
4. Set the approved residence origin to the immutable version directory and
   run the website and iOS QA checklist.
5. Roll back by repointing the origin to the prior immutable directory and
   purging only the five-minute manifest cache. Never delete the prior GLBs
   during the rollback window.

Required authorization before step 2: owner approval for production upload,
CDN path/origin, cache policy and release flag enablement.
