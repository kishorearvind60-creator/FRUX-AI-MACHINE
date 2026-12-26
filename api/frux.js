const {
  DeveloperName,
  ApiVersion,
  MaximumPromptLength,
  ApplyCommonHeaders,
  SendJson,
} = require("../lib/FruxCore");

module.exports = function FruxHomeHandler(Request, Response) {
  ApplyCommonHeaders(Response);

  if (Request.method === "OPTIONS") {
    Response.status(204).end();
    return;
  }

  SendJson(Response, 200, {
    Developer: DeveloperName,
    Status: true,
    Name: "FRUX Prompt Fixer API",
    Version: ApiVersion,
    Endpoints: {
      Improve: "/api/frux-improve?prompt=YOUR_TEXT&model=claude&mode=coding&style=system&context=OPTIONAL",
      ImproveAsPlainText: "/api/frux-improve?prompt=YOUR_TEXT&format=text",
      Models: "/api/frux-models",
    },
    MaximumPromptLength,
  });
};
