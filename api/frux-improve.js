const {
  DeveloperName,
  FruxError,
  ApplyCommonHeaders,
  SendJson,
  SendFailure,
  ReadInput,
  ValidateInput,
  HasValidAccessKey,
  RequestFruxEngine,
} = require("../lib/FruxCore");

module.exports = async function FruxImproveHandler(Request, Response) {
  ApplyCommonHeaders(Response);

  if (Request.method === "OPTIONS") {
    Response.status(204).end();
    return;
  }

  if (Request.method !== "GET" && Request.method !== "POST") {
    SendFailure(Response, new FruxError(405, "Use GET or POST on this FRUX endpoint"));
    return;
  }

  try {
    if (!HasValidAccessKey(Request)) {
      throw new FruxError(401, "FRUX access key is missing or wrong");
    }

    const CheckedInput = ValidateInput(ReadInput(Request));
    const StartedAt = Date.now();

    if (CheckedInput.Format === "text") {
      await RequestFruxEngine(CheckedInput, (ReplyChunk) => {
        if (!Response.headersSent) {
          Response.status(200);
          Response.setHeader("Content-Type", "text/plain; charset=utf-8");
        }
        Response.write(ReplyChunk);
      });
      Response.end();
      return;
    }

    const ReplyParts = [];
    await RequestFruxEngine(CheckedInput, (ReplyChunk) => ReplyParts.push(ReplyChunk));

    SendJson(Response, 200, {
      Developer: DeveloperName,
      Status: true,
      Model: CheckedInput.Model,
      Mode: CheckedInput.Mode,
      Style: CheckedInput.Style,
      Reply: ReplyParts.join(""),
      ElapsedMilliseconds: Date.now() - StartedAt,
    });
  } catch (Failure) {
    SendFailure(Response, Failure);
  }
};
