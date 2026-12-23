"use strict";

var _mongoose = _interopRequireDefault(require("mongoose"));

var _nodeFs = _interopRequireDefault(require("node:fs"));

var _nodePath = _interopRequireDefault(require("node:path"));

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

for (var _i = 0, _arr = [".env.local", ".env"]; _i < _arr.length; _i++) {
  var envFile = _arr[_i];

  var fullPath = _nodePath["default"].resolve(process.cwd(), envFile);

  if (_nodeFs["default"].existsSync(fullPath)) {
    var _iteratorNormalCompletion3 = true;
    var _didIteratorError3 = false;
    var _iteratorError3 = undefined;

    try {
      for (var _iterator3 = _nodeFs["default"].readFileSync(fullPath, "utf8").split(/\r?\n/)[Symbol.iterator](), _step3; !(_iteratorNormalCompletion3 = (_step3 = _iterator3.next()).done); _iteratorNormalCompletion3 = true) {
        var line = _step3.value;
        var trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        var eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        var key = trimmed.slice(0, eqIdx).trim();
        var val = trimmed.slice(eqIdx + 1).trim();

        if (val.startsWith('"') && val.endsWith('"') || val.startsWith("'") && val.endsWith("'")) {
          val = val.slice(1, -1);
        }

        if (!process.env[key]) process.env[key] = val;
      }
    } catch (err) {
      _didIteratorError3 = true;
      _iteratorError3 = err;
    } finally {
      try {
        if (!_iteratorNormalCompletion3 && _iterator3["return"] != null) {
          _iterator3["return"]();
        }
      } finally {
        if (_didIteratorError3) {
          throw _iteratorError3;
        }
      }
    }
  }
}

var NEW_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "imay6sac";
var MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI in environment or .env.local");
  process.exit(1);
}

var isOldCloudinaryUrl = function isOldCloudinaryUrl(url) {
  if (!url || typeof url !== "string") return false;
  var trimmed = url.trim();

  if (!trimmed.includes("res.cloudinary.com") && !trimmed.includes("cloudinary.com")) {
    return false;
  }

  return !trimmed.includes("/".concat(NEW_CLOUD_NAME, "/")) && !trimmed.includes("".concat(NEW_CLOUD_NAME, "-res.cloudinary.com"));
};

function runScan() {
  var collection, products, matches, totalFlaggedUrls, _iteratorNormalCompletion, _didIteratorError, _iteratorError, _loop, _iterator, _step, _i2, _matches, item, _iteratorNormalCompletion2, _didIteratorError2, _iteratorError2, _iterator2, _step2, issue, reportPath;

  return regeneratorRuntime.async(function runScan$(_context) {
    while (1) {
      switch (_context.prev = _context.next) {
        case 0:
          _context.next = 2;
          return regeneratorRuntime.awrap(_mongoose["default"].connect(MONGODB_URI));

        case 2:
          console.log("Connected DB:", _mongoose["default"].connection.name, "| Host:", _mongoose["default"].connection.host);
          collection = _mongoose["default"].connection.db.collection("products");
          _context.next = 6;
          return regeneratorRuntime.awrap(collection.find({
            isArchived: {
              $ne: true
            }
          }, {
            projection: {
              name: 1,
              sku: 1,
              imageUrl: 1,
              gallery: 1,
              variants: 1
            }
          }).toArray());

        case 6:
          products = _context.sent;
          matches = [];
          totalFlaggedUrls = 0;
          _iteratorNormalCompletion = true;
          _didIteratorError = false;
          _iteratorError = undefined;
          _context.prev = 12;

          _loop = function _loop() {
            var prod = _step.value;
            var issues = [];

            if (isOldCloudinaryUrl(prod.imageUrl)) {
              issues.push({
                field: "product.imageUrl",
                url: prod.imageUrl
              });
            }

            if (Array.isArray(prod.gallery)) {
              prod.gallery.forEach(function (gUrl, idx) {
                if (isOldCloudinaryUrl(gUrl)) {
                  issues.push({
                    field: "product.gallery[".concat(idx, "]"),
                    url: gUrl
                  });
                }
              });
            }

            if (Array.isArray(prod.variants)) {
              prod.variants.forEach(function (v, idx) {
                var label = [v.color, v.size, v.sku].filter(Boolean).join(" / ") || "index ".concat(idx);

                if (isOldCloudinaryUrl(v.imageUrl)) {
                  issues.push({
                    field: "variant[".concat(idx, "] (").concat(label, ") -> _id: ").concat(v._id),
                    url: v.imageUrl
                  });
                }
              });
            }

            if (issues.length > 0) {
              totalFlaggedUrls += issues.length;
              matches.push({
                _id: prod._id.toString(),
                name: prod.name,
                sku: prod.sku || "N/A",
                issues: issues
              });
            }
          };

          for (_iterator = products[Symbol.iterator](); !(_iteratorNormalCompletion = (_step = _iterator.next()).done); _iteratorNormalCompletion = true) {
            _loop();
          }

          _context.next = 21;
          break;

        case 17:
          _context.prev = 17;
          _context.t0 = _context["catch"](12);
          _didIteratorError = true;
          _iteratorError = _context.t0;

        case 21:
          _context.prev = 21;
          _context.prev = 22;

          if (!_iteratorNormalCompletion && _iterator["return"] != null) {
            _iterator["return"]();
          }

        case 24:
          _context.prev = 24;

          if (!_didIteratorError) {
            _context.next = 27;
            break;
          }

          throw _iteratorError;

        case 27:
          return _context.finish(24);

        case 28:
          return _context.finish(21);

        case 29:
          console.log("\nScanned ".concat(products.length, " products."));
          console.log("Products with old Cloudinary URLs: ".concat(matches.length));
          console.log("Total old Cloudinary URLs found: ".concat(totalFlaggedUrls, "\n"));
          _i2 = 0, _matches = matches;

        case 33:
          if (!(_i2 < _matches.length)) {
            _context.next = 58;
            break;
          }

          item = _matches[_i2];
          console.log("- ".concat(item.name, " (ID: ").concat(item._id, ", SKU: ").concat(item.sku, ")"));
          _iteratorNormalCompletion2 = true;
          _didIteratorError2 = false;
          _iteratorError2 = undefined;
          _context.prev = 39;

          for (_iterator2 = item.issues[Symbol.iterator](); !(_iteratorNormalCompletion2 = (_step2 = _iterator2.next()).done); _iteratorNormalCompletion2 = true) {
            issue = _step2.value;
            console.log("    \u2022 ".concat(issue.field, ": ").concat(issue.url));
          }

          _context.next = 47;
          break;

        case 43:
          _context.prev = 43;
          _context.t1 = _context["catch"](39);
          _didIteratorError2 = true;
          _iteratorError2 = _context.t1;

        case 47:
          _context.prev = 47;
          _context.prev = 48;

          if (!_iteratorNormalCompletion2 && _iterator2["return"] != null) {
            _iterator2["return"]();
          }

        case 50:
          _context.prev = 50;

          if (!_didIteratorError2) {
            _context.next = 53;
            break;
          }

          throw _iteratorError2;

        case 53:
          return _context.finish(50);

        case 54:
          return _context.finish(47);

        case 55:
          _i2++;
          _context.next = 33;
          break;

        case 58:
          reportPath = _nodePath["default"].resolve(process.cwd(), "old-cloudinary-report.json");

          _nodeFs["default"].writeFileSync(reportPath, JSON.stringify(matches, null, 2));

          console.log("\nSaved full report to ".concat(reportPath));
          _context.next = 63;
          return regeneratorRuntime.awrap(_mongoose["default"].disconnect());

        case 63:
        case "end":
          return _context.stop();
      }
    }
  }, null, null, [[12, 17, 21, 29], [22,, 24, 28], [39, 43, 47, 55], [48,, 50, 54]]);
}

runScan()["catch"](function _callee(err) {
  return regeneratorRuntime.async(function _callee$(_context2) {
    while (1) {
      switch (_context2.prev = _context2.next) {
        case 0:
          console.error("Scan error:", err);
          _context2.next = 3;
          return regeneratorRuntime.awrap(_mongoose["default"].disconnect());

        case 3:
          process.exit(1);

        case 4:
        case "end":
          return _context2.stop();
      }
    }
  });
});