# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from pathlib import PurePosixPath

from plane.db.models import FileAsset


# Previous Vite builds bundled these JPEGs. Keep their filenames and byte sizes
# to recognize existing copies uploaded through the preset picker.
LEGACY_PROJECT_COVERS = {
    ("image_1-8ncaj2f5.jpg", 274081): 1,
    ("image_2-Cbu4qct1.jpg", 150636): 2,
    ("image_3-tJsmKOeq.jpg", 76288): 3,
    ("image_4-BIaW7dFO.jpg", 101518): 4,
    ("image_5-BMCrXMZF.jpg", 170462): 5,
    ("image_6-DYKe1XQu.jpg", 19386): 6,
    ("image_7-ID2wQUdP.jpg", 71730): 7,
    ("image_8-DWH0LRz9.jpg", 72479): 8,
    ("image_9-B2leaWem.jpg", 221582): 9,
    ("image_10-DgxArbnE.jpg", 77704): 10,
    ("image_11-DJCGEHgn.jpg", 163445): 11,
    ("image_12-Bt4XfBD3.jpg", 31278): 12,
    ("image_13-2tKqdk9L.jpg", 45418): 13,
    ("image_14-BGta73kB.jpg", 186911): 14,
    ("image_15-BQTqAD9N.jpg", 84063): 15,
    ("image_16-CIImVKJN.jpg", 165310): 16,
    ("image_17-fngcXhhl.jpg", 57385): 17,
    ("image_18-kCAZcZ9O.jpg", 100019): 18,
    ("image_19-BNDOXf3L.jpg", 126252): 19,
    ("image_20-CBIxs7Xv.jpg", 388460): 20,
    ("image_21-c7xsluba.jpg", 22939): 21,
    ("image_22-DPrjCdTt.jpg", 151529): 22,
    ("image_23-3daIXVWa.jpg", 37096): 23,
    ("image_24-C0ZJ8wGE.jpg", 98975): 24,
    ("image_25-DCnSCXip.jpg", 90953): 25,
    ("image_26-C3h6Us29.jpg", 157020): 26,
    ("image_27-m4Hk3VFG.jpg", 86271): 27,
    ("image_28-C6Wkd2EQ.jpg", 59221): 28,
    ("image_29-cesF6ww3.jpg", 224208): 29,
}


def get_legacy_project_cover_preset(asset: FileAsset | None) -> int | None:
    if (
        asset is None
        or asset.entity_type != FileAsset.EntityTypeContext.PROJECT_COVER
        or not asset.is_uploaded
        or asset.is_deleted
        or (asset.attributes or {}).get("type") != "image/jpeg"
        or not asset.asset
    ):
        return None

    # The upload path prefixes each original filename with a random UUID.
    filename = PurePosixPath(asset.asset.name).name.partition("-")[2]
    return LEGACY_PROJECT_COVERS.get((filename, asset.size))
