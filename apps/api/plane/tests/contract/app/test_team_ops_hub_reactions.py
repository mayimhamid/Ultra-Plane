# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# ruff: noqa: F401, F811
"""Reactions on Hub messages: an emoji is put on and taken off by the same call."""

import pytest
from django.utils import timezone

from plane.team_ops.models import HubChannel, HubMessage
from plane.team_ops.services import hub
from plane.team_ops.views.hub import HubMessageListEndpoint, _message_payload
from plane.tests.contract.app.team_ops_support import (
    _no_broker,
    admin,
    admin_client,
    colleague,
    guest,
    lead,
    lead_client,
    member,
    member_client,
    other_workspace,
    outsider,
    url,
    workspace,
)


def general(client, workspace):
    rows = client.get(url(workspace, "hub/channels/")).data["results"]
    return next(row["id"] for row in rows if row["kind"] == "GENERAL")


def say(client, workspace, channel, body="hello"):
    response = client.post(url(workspace, f"hub/channels/{channel}/messages/"), {"body": body}, format="json")
    assert response.status_code == 201, response.data
    return response.data["id"]


def react(client, workspace, message, emoji):
    return client.post(url(workspace, f"hub/messages/{message}/reactions/"), {"emoji": emoji}, format="json")


@pytest.mark.contract
class TestHubReactions:
    def test_unread_counts_use_one_query(self, workspace, member, lead, django_assert_num_queries):
        channels = list(
            HubChannel.objects.bulk_create(
                [HubChannel(workspace=workspace, kind=kind) for kind in (HubChannel.Kind.GENERAL, HubChannel.Kind.NEWS)]
            )
        )
        first, second = channels
        HubMessage.objects.create(channel=first, author=lead, body="Already read")
        hub.mark_read(first, member)
        HubMessage.objects.create(channel=first, author=member, body="My own message")
        HubMessage.objects.create(channel=first, author=lead, body="New")
        HubMessage.objects.create(channel=second, author=lead, body="Deleted", is_deleted=True)
        with django_assert_num_queries(1):
            counts = hub.unread_counts(member, channels)
        assert counts == {first.id: 1, second.id: 0}

    def test_message_page_has_no_per_avatar_queries(self, workspace, member, lead, django_assert_max_num_queries):
        from plane.db.models import FileAsset

        avatar = FileAsset.objects.create(
            user=lead, entity_type=FileAsset.EntityTypeContext.USER_AVATAR, asset="av.webp"
        )
        lead.avatar_asset = avatar
        lead.save(update_fields=["avatar_asset"])
        channel = hub.channel_for_kind(workspace, HubChannel.Kind.GENERAL)
        HubMessage.objects.bulk_create([HubMessage(channel=channel, author=lead, body=str(i)) for i in range(20)])
        with django_assert_max_num_queries(4):
            rows = [_message_payload(message, member) for message in HubMessageListEndpoint()._messages(channel)]
        assert len(rows) == 20 and all(row["author"]["avatar_url"] == avatar.asset_url for row in rows)

    def test_change_batches_keep_messages_with_equal_timestamps(self, member_client, workspace, lead, monkeypatch):
        from datetime import timedelta
        from plane.team_ops.views import hub as hub_views

        monkeypatch.setattr(hub_views, "CHANGE_BATCH_SIZE", 2)
        channel = general(member_client, workspace)
        endpoint = url(workspace, f"hub/channels/{channel}/messages/")
        stamp = timezone.now()
        messages = HubMessage.objects.bulk_create(
            [HubMessage(channel_id=channel, author=lead, body=str(i)) for i in range(5)]
        )
        HubMessage.objects.filter(pk__in=[message.pk for message in messages]).update(updated_at=stamp)
        params = {"since": (stamp - timedelta(seconds=1)).isoformat()}
        seen = []
        for _ in range(3):
            response = member_client.get(endpoint, params)
            assert response.status_code == 200
            seen.extend(row["id"] for row in response.data["results"])
            params = {"since": response.data["server_time"], "after_id": response.data["after_id"]}
        assert not params["after_id"]
        assert len(seen) == len(set(seen)) == 5

    def test_reacting_twice_takes_the_reaction_off(self, member_client, workspace):
        message = say(member_client, workspace, general(member_client, workspace))
        first = react(member_client, workspace, message, "👍")
        assert first.status_code == 200
        assert first.data["reactions"] == [
            {"emoji": "👍", "count": 1, "mine": True, "people": [first.data["reactions"][0]["people"][0]]}
        ]
        assert react(member_client, workspace, message, "👍").data["reactions"] == []

    def test_reactions_of_two_people_are_counted_and_seen_by_both(self, member_client, lead_client, workspace):
        channel = general(member_client, workspace)
        message = say(member_client, workspace, channel)
        react(member_client, workspace, message, "❤️")
        reaction = react(lead_client, workspace, message, "❤️").data["reactions"][0]
        assert reaction["count"] == 2 and reaction["mine"] is True
        listed = member_client.get(url(workspace, f"hub/channels/{channel}/messages/")).data["results"]
        assert next(m for m in listed if m["id"] == message)["reactions"][0]["count"] == 2

    def test_a_reaction_is_an_emoji_not_text(self, member_client, workspace):
        message = say(member_client, workspace, general(member_client, workspace))
        assert react(member_client, workspace, message, "ok").status_code == 400
        assert react(member_client, workspace, message, "").status_code == 400

    def test_a_reaction_shows_up_when_polling_for_changes(self, member_client, lead_client, workspace):
        channel = general(member_client, workspace)
        message = say(member_client, workspace, channel)
        since = member_client.get(url(workspace, f"hub/channels/{channel}/messages/")).data["server_time"]
        react(lead_client, workspace, message, "🙏")
        changed = member_client.get(url(workspace, f"hub/channels/{channel}/messages/"), {"since": since}).data
        assert [m["id"] for m in changed["results"]] == [message]
