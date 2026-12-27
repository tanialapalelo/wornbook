# Third-party work in this repository

The [MIT License](LICENSE) covers this project's own code and drawings. The
work below keeps its own license.

- **U²-Net (`web/src/model/u2netp.onnx`)**, the small model that finds the
  garment on a photo. Copyright its authors (Xuebin Qin and others),
  [xuebinqin/U-2-Net](https://github.com/xuebinqin/U-2-Net), Apache License 2.0
  ([licenses/Apache-2.0.txt](licenses/Apache-2.0.txt)). Unchanged copy of the
  ONNX conversion from [danielgatis/rembg](https://github.com/danielgatis/rembg),
  release `v0.0.0`, SHA-256
  `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`.
- **Sample clothes (`internal/samples`, seven of them also in
  `web/src/contoh`)**, cut out from photos in
  [alexeygrigorev/clothing-dataset](https://github.com/alexeygrigorev/clothing-dataset),
  CC0 1.0. The `samples.json` files have the original ids.
- **Icons (`web/src/icons.ts`)**, from
  [Lucide](https://github.com/lucide-icons/lucide), ISC License
  ([licenses/lucide.txt](licenses/lucide.txt)).
- **Weather data**, from [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0,
  free for non-commercial use. Fetched while running, not part of the repository.
- **Fonts (`web/src/fonts`)**, La Belle Aurore by Kimberly Geswein and
  Lora by the Lora Project Authors, SIL Open Font License 1.1, texts next to
  the files.
