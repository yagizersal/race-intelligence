# RACEINTEL — V4.1 QA & Regression
Test tarihi: 26 Aralık 2026. Model ağırlıkları, çalışma zamanı maliyeti ve veri kapsamı değiştirilmedi.

## Test kapsamı
| Test grubu | Kapsam | Sonuç |
|---|---:|---|
| Gerçek tarayıcı yarış ve pilot seçimleri | 4 yarış × 20 pilot = 80 | PASS |
| Gerçek tarayıcı sekme/filtre geçişi | 6 ekran, tur, replay, rakip, manuel/senkron telemetri, strateji, 5 holdout seçimi | PASS |
| Ham tur verisi kayıtları | 4.513 | PASS |
| Ham araç / GPS gözlemleri | 272.520 + 272.520 | PASS |
| Pit olayları | 147 | PASS |
| Pozisyon / gap feed olayları | 1.574 / 71.608 | PASS |
| Tur bazlı rank kontrolleri | 5.020 | PASS |
| KPI ve tahmin hesaplama (JS kodu + bağımsız Python fixture) | 5.020 pilot/tur; 3.711 uygun tahmin | PASS |
| Overview ve comparison sınır tur rendering mantığı | 240 (ilk/28/son) | PASS |
| Sıralı farklı pilot çiftleri, comparison rendering mantığı | 1.520 | PASS |
| Telemetri tur pencereleri | 4.470 | PASS |
| Strateji sınır tur / 1-2 stop maliyet hesabı | 240 | PASS |
| Replay clock-position eşleşmesi | 5.000 | PASS |
| Pairwise aynı tur delta kontrolü (hesaplama; DOM testi değil) | 95.380 | PASS |
| Bağımsız test tahminleri / model metrikleri | 3.583 | PASS |
| Portre dosya bütünlüğü | 20 | PASS |
Test edilen 1363×936 tarayıcı görünümünde altı ekranın canvas alanları render edildi, yatay taşma ve uygulama kaynaklı console error gözlenmedi. Fiziksel iOS/Android ve tüm tarayıcı türlerinde test yapılmadı. Model ve kariyer ölçümleri kendi kapsamlarında sabittir; model sekmesinde yarış filtresi gizlenir.

## Düzeltilen davranışlar
- Replay'den çıkıp başka sekmede tur değiştirdikten sonra Replay'e dönüldüğünde eski tur seçimi geri geliyordu; tur imleci senkronize edildi.
- Japonya arşivinde kırmızı bayrak kaynaklı geriye giden lap clock: sıradaki tur için önceki tur tamamlanma timestamp'inden sonraki ilk gerçek kayıt seçildi. Monaco ilk tur için zaman kaydı yok, tamamlanmış tur gibi gösterilmiyor.
- Sıralama, pilotun aynı numaralı tur kaydının varlığına bağlı olmaktan çıkarıldı. Ortak lap-clock anındaki kaynak pozisyon feed'i kullanılır; aktif olmayan sürücüler için son raporlanan pozisyon olabileceği gösterilir. Bu resmi final klasman değildir.
- Dual replay seçilen turu takip eder. Telemetri ve overview asenkron yüklerinde eski seçim sonucu engellenir. Yüklenme/eksik kayıt/alternatif capture açıkça etiketlenir. GPS marker sadece yakın gerçek örnek varsa gösterilir.
- Aynı pilotla kendisini karşılaştırma engellendi. Rakip ana pilot seçilirse eski ana pilotla değiştirilir.
- Pit ufku yarış bitişine bağlı kalır, manuel ufuk ayrı çalışır. Arşiv pit-loss proxy seçimi turla güncellenir; manuel değer ve varsayılan açıkça belirtilir. Son tur için senaryo geçersiz.
- Eksik veri KPI/grafiklerde boşluk/çizgi yok/— olarak görünür. Model test yarışında MAE baseline'dan daha iyi olduğunda yalnızca o satır vurgulanır.
- Model sayfası tüm 24 yarışlık model deneyidir, yarış/pilot/tur filtrelerinden bağımsız. Kariyer 2024 sonuna kadardır ve tur cursor ile değişmez.

## Tekrar çalıştırma
- Node 18+: `node qa/qa_logic.cjs` (tarayıcı dışı Uygulama JS kodu + bağımsız Python fixture, DOM stubları). Gerçek tarayıcı testi ayrıca yapıldı; bu script fiziksel tarayıcı emülasyonu değildir.
- Ham veri testi: `python training/collect_v4.py` ardından `python qa/qa_data.py`. Eğitim/veri dosyaları sağlanmıştır; ham API cache dağıtılmaz. Kaynak erişim koşullarına bağlıdır. Python NumPy ve Pillow gerekir.
- JSON sonuçları ve beklenen değer fixture'ı qa dizininde.
- 3.583 holdout CSV satırı üzerinden MAE 0.454919 s, RMSE 0.735126 s. Yuvarlanmış CSV satırlarından interval coverage %84.147; modelin yuvarlanmamış değeri %84.12. Fark CSV yuvarlamasından gelir.

## Sınırlar
Dört yarış interaktif; 24 yarış model eğitimi/validasyon/kalibrasyon/test kapsamı. Arşiv verisi bulunmayan tur/alanlar türetilmez. Tahmin ve strateji araştırma amaçlı; modelin test MAE'si median baseline'ı geçmedi, fakat RMSE daha iyi. Sonuçlar model sekmesinde şeffaf biçimde gösterilir.

## V4.2 – Pace advantage düzeltmesi
Önceki radar (100 × çiftin en hızlı ölçümü / pilotun ölçümü) yakın süreleri %97–100 civarına sıkıştırdığı için görsel farklar seçilemiyordu. Yeni karşılıklı çubuk grafik doğrudan saniye farkını, iki ölçümün gerçek değerlerini ve daha hızlı pilotu gösterir. Beş metrik seçili yarış/pilot çifti/tura göre yeniden hesaplanır. Sektörler her pilotun seçilen tura kadar kaydettiği kendi en iyi temiz turundan alınır. Veri yoksa sıfır fark gösterilmez; eşitlik 1 ms hassasiyetinde gösterilir. Yarışın en iyi turu yeni rekor yoksa doğal olarak değişmez.
- 95.380 yarış/pilot çifti/tur kombinasyonu, 476.900 metrik: bağımsız arşiv hesaplamalarıyla eşleşti. 84.340 eksik metrik, 260 eşit, iki yön için 196.150'şer fark doğrulandı.
- Tarayıcı: Bahrain VER/HAM 28. tur en iyi temiz tur farkı 1.104 s; LEC seçilince 1.272 s. 57. tur VER/LEC farkı 1.482 s. İlk turda karşılaştırılabilir temiz tur yok (0/5). Konsol hatası görülmedi.
- Model ve model metrikleri değiştirilmedi.
- V4.1 regresyon testleri yeni sürüm ile tekrar başarıyla çalıştı: 5.020 pilot/tur gözlemi, 1.520 pilot çifti ekranı, 4.470 telemetri seçimi, 240 strateji senaryosu, 5.000 replay sıra kontrolü, 95.380 aynı tur farkı ve 5 model holdout seçimi.
