export function onRequest() {
  return Response.json({
    status: "online",
    application: "Christmas POS",
    version: "0.1.0"
  });
}