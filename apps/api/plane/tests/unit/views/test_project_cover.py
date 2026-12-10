# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import pytest

from plane.app.serializers.project import ProjectListSerializer
from plane.db.models import FileAsset, Project


@pytest.mark.unit
def test_project_list_resolves_an_existing_preset_without_replacing_its_asset_url():
    asset = FileAsset(
        entity_type=FileAsset.EntityTypeContext.PROJECT_COVER,
        attributes={"type": "image/jpeg"},
        asset="workspace/f412a9a72cd7441e82c0bcb459589f43-image_16-CIImVKJN.jpg",
        size=165310,
        is_uploaded=True,
    )
    project = Project(cover_image_asset=asset)
    fields = ["cover_image_url", "cover_image_preset"]

    serialized = ProjectListSerializer(project, fields=fields).data
    assert serialized["cover_image_url"] == asset.asset_url
    assert serialized["cover_image_preset"] == 16

    asset.size = 100
    assert ProjectListSerializer(project, fields=fields).data["cover_image_preset"] is None

    project.cover_image_asset = None
    project.cover_image = "https://images.unsplash.com/photo-123"
    serialized = ProjectListSerializer(project, fields=fields).data
    assert serialized["cover_image_url"] == project.cover_image
    assert serialized["cover_image_preset"] is None
