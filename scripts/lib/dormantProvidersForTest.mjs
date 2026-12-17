/**
 * YALNIZCA TESTLER İÇİN — kapalı duran dış kaynak kodunu sınamak.
 *
 * Üretimde dış veri kaynaklarına giden istekler kapalıdır
 * (data/operations-policy.json → externalSources, services/externalSources.js).
 * Kod ise yerinde durur ve bozulmamalıdır: site sahibi bir gün yeniden açmaya
 * karar verirse çalışır hâlde olmalı. O kod yollarını SAHTE `fetch` ile sınayan
 * testler bu modülü İLK import olarak alır; modül, anahtarın belgelenmiş
 * "yeniden aç" ortam değişkenlerini yalnızca o test süreci için tanımlar.
 *
 * Bu, kapalılığı gevşetmez: değişkenler depoya ya da dağıtıma yazılmaz ve
 * kapalılığın kendisi scripts/test-external-sources.mjs ile ayrıca denetlenir.
 */
process.env.FUTBOLRADAR_PAID_PROVIDER_REQUESTS = "enabled";
process.env.FUTBOLRADAR_FOOTBALL_DATA_REQUESTS = "enabled";
process.env.FUTBOLRADAR_THESPORTSDB_REQUESTS = "enabled";
