# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Asset URLs are served inline only for allow-listed image types, with the response
Content-Type pinned to that type. Any other type, or a missing type, is served as an
attachment with no Content-Type override."""

from io import BytesIO
from unittest import mock

import pytest
from botocore.exceptions import ClientError
from rest_framework.test import APIClient

from plane.db.models import DeployBoard, FileAsset, Project
from plane.settings.storage import S3Storage


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize(
    "claimed_type, expected_disposition, expected_type",
    [
        ("image/png", "inline", "image/png"),
        ("image/svg+xml", "attachment", None),
        ("text/html", "attachment", None),
        (None, "attachment", None),
    ],
)
def test_static_asset_disposition_follows_allow_list(
    workspace, create_user, claimed_type, expected_disposition, expected_type, settings
):
    settings.USE_MINIO = False
    attributes = {"name": "a.png", "size": 10}
    if claimed_type:
        attributes["type"] = claimed_type
    asset = FileAsset.objects.create(
        attributes=attributes,
        asset=f"{workspace.id}/avatar",
        size=10,
        workspace=workspace,
        user=create_user,
        created_by=create_user,
        entity_type=FileAsset.EntityTypeContext.USER_AVATAR,
        is_uploaded=True,
    )

    with mock.patch("plane.settings.storage.boto3") as mock_boto3:
        s3_client = mock_boto3.client.return_value
        s3_client.generate_presigned_url.return_value = "https://signed.example/avatar"
        response = APIClient().get(f"/api/assets/v2/static/{asset.id}/")

    assert response.status_code == 302
    params = s3_client.generate_presigned_url.call_args.kwargs["Params"]
    assert params["ResponseContentDisposition"].split(";")[0] == expected_disposition
    assert params.get("ResponseContentType") == expected_type
    assert "a.png" in params["ResponseContentDisposition"]


@pytest.fixture
def local_avatar(workspace, create_user, settings):
    settings.USE_MINIO = True
    settings.AWS_S3_ENDPOINT_URL = "http://minio:9000"
    return FileAsset.objects.create(
        attributes={"name": "avatar.webp", "type": "image/webp"},
        asset=f"{workspace.id}/avatar.webp",
        workspace=workspace,
        user=create_user,
        entity_type=FileAsset.EntityTypeContext.USER_AVATAR,
        is_uploaded=True,
    )


@pytest.mark.contract
@pytest.mark.django_db
def test_local_avatar_streams_from_storage_with_a_private_cache(local_avatar):
    pixels = b"avatar bytes"
    body = BytesIO(pixels)
    with mock.patch.object(S3Storage, "get_object", return_value={"Body": body, "ContentLength": len(pixels)}) as get:
        response = APIClient().get(local_avatar.asset_url)

    assert response.status_code == 200
    assert response["Content-Type"] == "image/webp"
    assert response["Content-Length"] == str(len(pixels))
    assert response["Cache-Control"] == "private, max-age=86400, stale-while-revalidate=604800"
    assert response["X-Content-Type-Options"] == "nosniff"
    assert b"".join(response.streaming_content) == pixels
    response.close()
    assert body.closed
    get.assert_called_once_with(local_avatar.asset.name)


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize(
    "entity_type",
    [
        FileAsset.EntityTypeContext.PROJECT_COVER,
        FileAsset.EntityTypeContext.WORKSPACE_LOGO,
    ],
)
def test_local_cover_and_logo_stream_from_storage_with_long_cache(workspace, create_user, settings, entity_type):
    settings.USE_MINIO = True
    settings.AWS_S3_ENDPOINT_URL = "http://minio:9000"
    asset = FileAsset.objects.create(
        attributes={"name": "cover.webp", "type": "image/webp"},
        asset=f"{workspace.id}/cover.webp",
        workspace=workspace,
        created_by=create_user,
        entity_type=entity_type,
        is_uploaded=True,
    )
    pixels = b"cover bytes"
    body = BytesIO(pixels)
    with mock.patch.object(
        S3Storage, "get_object", return_value={"Body": body, "ContentLength": len(pixels), "ETag": '"abc"'}
    ):
        response = APIClient().get(asset.asset_url)

    assert response.status_code == 200
    assert response["Content-Type"] == "image/webp"
    assert response["Cache-Control"] == "private, max-age=86400, stale-while-revalidate=604800"
    assert response["ETag"] == '"abc"'
    assert b"".join(response.streaming_content) == pixels
    response.close()


@pytest.mark.contract
@pytest.mark.django_db
def test_missing_local_avatar_returns_404(local_avatar):
    missing = ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
    with mock.patch.object(S3Storage, "get_object", side_effect=missing):
        response = APIClient().get(local_avatar.asset_url)

    assert response.status_code == 404


@pytest.mark.contract
@pytest.mark.django_db
def test_local_avatar_preserves_signed_redirect_for_range_requests(local_avatar):
    with (
        mock.patch.object(S3Storage, "get_object") as get,
        mock.patch.object(S3Storage, "generate_presigned_url", return_value="https://signed.example/avatar"),
    ):
        response = APIClient().get(local_avatar.asset_url, HTTP_RANGE="bytes=0-10")

    assert response.status_code == 302
    assert response["Location"] == "https://signed.example/avatar"
    get.assert_not_called()


@pytest.mark.contract
@pytest.mark.django_db
def test_local_avatar_keeps_untrusted_types_on_the_attachment_path(local_avatar):
    local_avatar.attributes["type"] = "image/svg+xml"
    local_avatar.save(update_fields=["attributes"])

    with (
        mock.patch.object(S3Storage, "get_object") as get,
        mock.patch("plane.settings.storage.boto3") as mock_boto3,
    ):
        sign = mock_boto3.client.return_value.generate_presigned_url
        sign.return_value = "https://signed.example/avatar"
        response = APIClient().get(local_avatar.asset_url)

    assert response.status_code == 302
    assert sign.call_args.kwargs["Params"]["ResponseContentDisposition"].startswith("attachment;")
    get.assert_not_called()


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize(
    "claimed_type, expected_disposition, expected_type",
    [
        ("image/png", "inline", "image/png"),
        ("image/svg+xml", "attachment", None),
    ],
)
def test_spaces_asset_disposition_follows_allow_list(
    workspace, create_user, claimed_type, expected_disposition, expected_type
):
    project = Project.objects.create(name="Board Project", identifier="BRD", workspace=workspace)
    deploy_board = DeployBoard.objects.create(
        entity_name="project", entity_identifier=project.id, project=project, workspace=workspace
    )
    asset = FileAsset.objects.create(
        attributes={"name": "a.png", "type": claimed_type, "size": 10},
        asset=f"{workspace.id}/description",
        size=10,
        workspace=workspace,
        project=project,
        created_by=create_user,
        entity_type=FileAsset.EntityTypeContext.ISSUE_DESCRIPTION,
        is_uploaded=True,
    )

    with mock.patch("plane.settings.storage.boto3") as mock_boto3:
        s3_client = mock_boto3.client.return_value
        s3_client.generate_presigned_url.return_value = "https://signed.example/description"
        response = APIClient().get(f"/api/public/assets/v2/anchor/{deploy_board.anchor}/{asset.id}/")

    assert response.status_code == 302
    params = s3_client.generate_presigned_url.call_args.kwargs["Params"]
    assert params["ResponseContentDisposition"].split(";")[0] == expected_disposition
    assert params.get("ResponseContentType") == expected_type
    assert "a.png" in params["ResponseContentDisposition"]


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize(
    "attributes, expected_disposition",
    [
        ({"name": 123, "type": "image/png", "size": 10}, "inline"),
        ({"name": "a.png", "type": 123, "size": 10}, "attachment"),
    ],
)
def test_static_asset_with_non_string_attributes_still_redirects(
    workspace, create_user, attributes, expected_disposition, settings
):
    settings.USE_MINIO = False
    asset = FileAsset.objects.create(
        attributes=attributes,
        asset=f"{workspace.id}/avatar",
        size=10,
        workspace=workspace,
        user=create_user,
        created_by=create_user,
        entity_type=FileAsset.EntityTypeContext.USER_AVATAR,
        is_uploaded=True,
    )

    with mock.patch("plane.settings.storage.boto3") as mock_boto3:
        s3_client = mock_boto3.client.return_value
        s3_client.generate_presigned_url.return_value = "https://signed.example/avatar"
        response = APIClient().get(f"/api/assets/v2/static/{asset.id}/")

    assert response.status_code == 302
    params = s3_client.generate_presigned_url.call_args.kwargs["Params"]
    assert params["ResponseContentDisposition"].startswith(f"{expected_disposition}; filename*=UTF-8''")
