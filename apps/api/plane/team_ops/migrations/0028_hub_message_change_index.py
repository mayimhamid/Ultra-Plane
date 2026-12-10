# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("team_ops", "0027_hub_links_and_pins")]
    operations = [
        AddIndexConcurrently(
            model_name="hubmessage",
            index=models.Index(fields=["channel", "updated_at", "id"], name="tops_hm_channel_updated_idx"),
        ),
    ]
