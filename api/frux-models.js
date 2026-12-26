const {
  DeveloperName,
  DefaultModel,
  DefaultMode,
  DefaultStyle,
  ModelCatalog,
  ModeCatalog,
  StyleCatalog,
  ApplyCommonHeaders,
  SendJson,
} = require("../lib/FruxCore");

module.exports = function FruxModelsHandler(Request, Response) {
  ApplyCommonHeaders(Response);

  if (Request.method === "OPTIONS") {
    Response.status(204).end();
    return;
  }

  SendJson(Response, 200, {
    Developer: DeveloperName,
    Status: true,
    Models: ModelCatalog,
    Modes: ModeCatalog,
    Styles: StyleCatalog,
    Defaults: {
      Model: DefaultModel,
      Mode: DefaultMode,
      Style: DefaultStyle,
    },
    Note: "Any other lowercase value is passed to the FRUX engine as it is",
  });
};
